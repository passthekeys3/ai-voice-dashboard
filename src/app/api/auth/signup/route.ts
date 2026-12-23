import { NextRequest, NextResponse } from 'next/server';
import { agencyNameOrDefault, cleanName } from '@/lib/agency-name';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { sendEmail } from '@/lib/email/send';
import { welcomeEmail } from '@/lib/email/templates';
import { sendVerificationEmail } from '@/lib/auth/verification-email';
import { safeParseJson } from '@/lib/validation';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { createAgency, trialFor } from '@/lib/onboarding/new-agency';

// Use admin client to bypass RLS for signup
// Created lazily so importing this module (e.g. during `next build` page-data
// collection on a deploy without the service key) never throws.
let _supabaseAdmin: SupabaseClient | null = null;
function getSupabaseAdmin() {
    if (!_supabaseAdmin) {
        _supabaseAdmin = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        );
    }
    return _supabaseAdmin;
}

export async function POST(request: NextRequest) {
    try {
        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const { email, password, fullName, agencyName = '', promoCode, intent, _hp, _t } = bodyOrError;

        // Honeypot field — if filled, silently reject (bots auto-fill hidden fields)
        // Timing check — real users take at least 3 seconds to fill a signup form
        if (_hp || (typeof _t === 'number' && _t < 3)) {
            const reason = _hp ? 'honeypot' : 'timing';
            console.warn(`[SIGNUP BOT BLOCKED] reason=${reason} email=${typeof email === 'string' ? email : 'unknown'} elapsed=${_t}s`);
            // Return fake success to not tip off the bot
            return NextResponse.json({ success: true, message: 'Please check your email to verify your account' });
        }

        if (!email || !password || !fullName) {
            return NextResponse.json(
                { error: 'Name, email and password are required' },
                { status: 400 }
            );
        }

        // Validate email format
        if (typeof email !== 'string' || !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) {
            return NextResponse.json(
                { error: 'Invalid email format' },
                { status: 400 }
            );
        }

        // Validate input lengths
        if (typeof fullName !== 'string' || fullName.length > 200) {
            return NextResponse.json({ error: 'Name is too long' }, { status: 400 });
        }
        if (typeof agencyName !== 'string' || agencyName.length > 200) {
            return NextResponse.json({ error: 'Agency name is too long' }, { status: 400 });
        }

        // Sanitize names: strip HTML-sensitive chars and control characters
        const sanitizedName = cleanName(fullName);
        const sanitizedAgencyName = agencyNameOrDefault(agencyName, sanitizedName);

        if (!sanitizedName) {
            return NextResponse.json(
                { error: 'Name contains invalid characters' },
                { status: 400 }
            );
        }

        if (password.length < 8) {
            return NextResponse.json(
                { error: 'Password must be at least 8 characters' },
                { status: 400 }
            );
        }
        if (password.length > 128) {
            return NextResponse.json(
                { error: 'Password must be less than 128 characters' },
                { status: 400 }
            );
        }

        // Password complexity: require at least one uppercase, one lowercase, one number
        if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
            return NextResponse.json(
                { error: 'Password must include uppercase, lowercase, and a number' },
                { status: 400 }
            );
        }

        // Validate promo code BEFORE creating auth user to avoid cleanup race conditions
        const trial = trialFor(promoCode);
        if ('problem' in trial) return NextResponse.json({ error: trial.problem }, { status: 400 });

        // Create user with admin client
        // email_confirm: true = auto-confirmed (no verification email needed)
        // email_confirm: false = unconfirmed (must verify via email before login)
        const skipVerification = process.env.SKIP_EMAIL_VERIFICATION === 'true';
        const { data: authData, error: authError } = await getSupabaseAdmin().auth.admin.createUser({
            email,
            password,
            email_confirm: skipVerification,
            user_metadata: {
                full_name: sanitizedName,
                agency_name: sanitizedAgencyName,
                role: 'agency_admin',
                ...cleanIntent(intent),
            },
        });

        if (authError) {
            console.error('Signup auth error:', authError.status);
            // Surface duplicate email errors clearly
            if (authError.message?.includes('already been registered') || authError.message?.includes('already exists')) {
                return NextResponse.json({ error: 'An account with this email already exists', accountExists: true }, { status: 400 });
            }
            return NextResponse.json({ error: 'Failed to create account' }, { status: 400 });
        }

        if (!authData.user) {
            return NextResponse.json({ error: 'Failed to create user' }, { status: 500 });
        }

        const agency = await createAgency(getSupabaseAdmin(), sanitizedAgencyName, trial);
        if ('error' in agency) {
            // Cleanup: delete the user if agency creation fails
            await getSupabaseAdmin().auth.admin.deleteUser(authData.user.id);
            console.error('[SIGNUP] Agency creation failed:', agency.error);
            return NextResponse.json({ error: 'Failed to create agency' }, { status: 500 });
        }

        // Create profile
        const { error: profileError } = await getSupabaseAdmin().from('profiles').insert({
            id: authData.user.id,
            email,
            full_name: sanitizedName,
            agency_id: agency.id,
            role: 'agency_admin',
        });

        if (profileError) {
            // Cleanup
            await getSupabaseAdmin().from('agencies').delete().eq('id', agency.id);
            await getSupabaseAdmin().auth.admin.deleteUser(authData.user.id);
            return NextResponse.json(
                { error: 'Failed to create profile' },
                { status: 500 }
            );
        }

        // Unverified accounts get only the verification email: the welcome email's
        // setup button would lead to a sign-in that fails until they confirm.
        let verificationEmailFailed = false;
        if (skipVerification) {
            // Send welcome email (background — guaranteed to complete via waitUntil)
            waitUntil(
                sendEmail({
                    to: email,
                    ...welcomeEmail({
                        userName: sanitizedName,
                        agencyName: sanitizedAgencyName,
                        trialDays: trial.isBeta ? undefined : trial.days,
                        isBeta: trial.isBeta,
                        betaEndDate: trial.isBeta ? trial.end : undefined,
                    }),
                }).catch(() => { /* logged inside sendEmail */ })
            );
        } else {
            verificationEmailFailed = !(await sendVerificationEmail(getSupabaseAdmin(), {
                email,
                userName: sanitizedName,
            }));
        }

        return NextResponse.json({
            success: true,
            message: skipVerification
                ? 'Account created successfully'
                : 'Please check your email to verify your account',
            skipVerification,
            ...(verificationEmailFailed ? { verificationEmailFailed } : {}),
        });
    } catch (error) {
        console.error('Signup error:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
