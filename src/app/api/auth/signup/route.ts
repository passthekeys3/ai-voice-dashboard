import { NextRequest, NextResponse } from 'next/server';
import { heardMetadata } from '@/lib/marketing/heard';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { sendEmail } from '@/lib/email/send';
import { welcomeEmail } from '@/lib/email/templates';
import { sendVerificationEmail } from '@/lib/auth/verification-email';
import { safeParseJson } from '@/lib/validation';
import { BETA_PRICE_ID, TRIAL_PRICE_ID } from '@/lib/billing/tiers';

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
        const { email, password, fullName, agencyName, promoCode, heardFrom, aiPrompt, _hp, _t } = bodyOrError;

        // Honeypot field — if filled, silently reject (bots auto-fill hidden fields)
        // Timing check — real users take at least 3 seconds to fill a signup form
        if (_hp || (typeof _t === 'number' && _t < 3)) {
            const reason = _hp ? 'honeypot' : 'timing';
            console.warn(`[SIGNUP BOT BLOCKED] reason=${reason} email=${typeof email === 'string' ? email : 'unknown'} elapsed=${_t}s`);
            // Return fake success to not tip off the bot
            return NextResponse.json({ success: true, message: 'Please check your email to verify your account' });
        }

        if (!email || !password || !fullName || !agencyName) {
            return NextResponse.json(
                { error: 'All fields are required' },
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
        const sanitizedName = fullName.replace(/[<>&]/g, '').replace(/[\x00-\x1f]/g, '').trim();
        const sanitizedAgencyName = agencyName.replace(/[<>&]/g, '').replace(/[\x00-\x1f]/g, '').trim();

        if (!sanitizedName || !sanitizedAgencyName) {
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
        const betaPromoCode = process.env.BETA_PROMO_CODE;
        const betaEndDateStr = process.env.BETA_TRIAL_END_DATE; // e.g. "2026-04-30"
        const isBeta = !!(
            promoCode &&
            typeof promoCode === 'string' &&
            betaPromoCode &&
            promoCode.trim().toLowerCase() === betaPromoCode.trim().toLowerCase()
        );

        if (promoCode && !isBeta) {
            return NextResponse.json({ error: 'Invalid promo code' }, { status: 400 });
        }

        // A beta code past its end date would create an account whose trial is already over
        const betaEndDate = betaEndDateStr ? new Date(betaEndDateStr + 'T23:59:59.999Z') : null;
        if (isBeta && betaEndDate && (isNaN(betaEndDate.getTime()) || betaEndDate.getTime() <= Date.now())) {
            return NextResponse.json(
                { error: 'This promo code has expired. You can still sign up without it for a free trial.' },
                { status: 400 }
            );
        }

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
                // Optional "How did you hear about BuildVoiceAI?" answer (see src/lib/marketing/heard.ts).
                ...heardMetadata(heardFrom, aiPrompt),
            },
        });

        if (authError) {
            console.error('Signup auth error:', authError.status);
            // Surface duplicate email errors clearly
            if (authError.message?.includes('already been registered') || authError.message?.includes('already exists')) {
                return NextResponse.json({ error: 'An account with this email already exists' }, { status: 400 });
            }
            return NextResponse.json({ error: 'Failed to create account' }, { status: 400 });
        }

        if (!authData.user) {
            return NextResponse.json({ error: 'Failed to create user' }, { status: 500 });
        }

        // Create agency with free trial (7 days standard, or beta end date for beta users)
        const baseSlug = sanitizedAgencyName.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'agency';
        const generateSlug = () => `${baseSlug}-${Math.random().toString(36).slice(2, 10)}`;
        const slug = generateSlug();
        const trialDays = parseInt(process.env.TRIAL_DAYS || '7', 10);

        let trialEnd: Date;
        if (isBeta && betaEndDate) {
            trialEnd = betaEndDate;
        } else {
            trialEnd = new Date();
            trialEnd.setDate(trialEnd.getDate() + trialDays);
        }

        const agencyInsert: Record<string, unknown> = {
            name: sanitizedAgencyName,
            slug,
            branding: {
                primary_color: '#0f172a',
                secondary_color: '#1e293b',
                accent_color: '#3b82f6',
                company_name: sanitizedAgencyName,
            },
            subscription_status: 'trialing',
            subscription_current_period_end: trialEnd.toISOString(),
            // Full Agency access until the trial (or beta) ends
            subscription_price_id: isBeta ? BETA_PRICE_ID : TRIAL_PRICE_ID,
            beta_ends_at: trialEnd.toISOString(),
            ...(isBeta ? { is_beta: true } : {}),
        };

        // Retry with new slug on unique constraint violation
        let agency: Record<string, unknown> | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            if (attempt > 0) agencyInsert.slug = generateSlug();
            const { data, error: agencyError } = await getSupabaseAdmin()
                .from('agencies')
                .insert(agencyInsert)
                .select()
                .single();

            if (!agencyError) {
                agency = data;
                break;
            }

            // Retry on unique constraint violation (slug collision)
            if (agencyError.code === '23505' && attempt < 2) continue;

            // Cleanup: delete the user if agency creation fails
            await getSupabaseAdmin().auth.admin.deleteUser(authData.user.id);
            return NextResponse.json(
                { error: 'Failed to create agency' },
                { status: 500 }
            );
        }

        if (!agency) {
            await getSupabaseAdmin().auth.admin.deleteUser(authData.user.id);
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
                        trialDays: isBeta ? undefined : trialDays,
                        isBeta,
                        betaEndDate: isBeta ? trialEnd : undefined,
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
