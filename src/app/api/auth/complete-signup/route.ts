import { NextRequest, NextResponse } from 'next/server';
import { createAuthClient, createServiceClient } from '@/lib/supabase/server';
import { waitUntil } from '@vercel/functions';
import { sendEmail } from '@/lib/email/send';
import { welcomeEmail } from '@/lib/email/templates';
import { safeParseJson } from '@/lib/validation';
import { agencyNameOrDefault, cleanName } from '@/lib/agency-name';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { createAgency, trialFor } from '@/lib/onboarding/new-agency';

/**
 * POST /api/auth/complete-signup
 *
 * Called after a Google OAuth sign-in when the user has no profile yet.
 * Creates the agency + profile for the already-authenticated user.
 */
export async function POST(request: NextRequest) {
    try {
        // Verify the user is authenticated
        const authSupabase = await createAuthClient();
        const { data: { user } } = await authSupabase.auth.getUser();

        if (!user?.email) {
            return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
        }

        const supabase = createServiceClient();

        // Prevent double-creation: check if profile already exists
        const { data: existingProfile } = await supabase
            .from('profiles')
            .select('id')
            .eq('id', user.id)
            .single();

        if (existingProfile) {
            return NextResponse.json({ error: 'Account already set up' }, { status: 400 });
        }

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const { agencyName = '', promoCode, intent } = bodyOrError;

        if (typeof agencyName !== 'string' || agencyName.length > 200) {
            return NextResponse.json({ error: 'Agency name is too long' }, { status: 400 });
        }

        // Get the user's name from their Google profile metadata
        const fullName = user.user_metadata?.full_name
            || user.user_metadata?.name
            || user.email.split('@')[0];
        const sanitizedName = cleanName(String(fullName)) || 'User';
        const sanitizedAgencyName = agencyNameOrDefault(agencyName, sanitizedName);

        const trial = trialFor(promoCode);
        if ('problem' in trial) return NextResponse.json({ error: trial.problem }, { status: 400 });

        const agency = await createAgency(supabase, sanitizedAgencyName, trial);
        if ('error' in agency) {
            console.error('[COMPLETE-SIGNUP] Agency creation failed:', agency.error);
            return NextResponse.json({ error: 'Failed to create agency' }, { status: 500 });
        }

        // Create profile
        const { error: profileError } = await supabase.from('profiles').insert({
            id: user.id,
            email: user.email,
            full_name: sanitizedName,
            agency_id: agency.id,
            role: 'agency_admin',
        });

        if (profileError) {
            // Cleanup: delete the agency
            await supabase.from('agencies').delete().eq('id', agency.id);
            console.error('[COMPLETE-SIGNUP] Profile creation failed:', profileError.code);
            return NextResponse.json({ error: 'Failed to create profile' }, { status: 500 });
        }

        // Remember what they described and picked before signing up. The account works without it.
        const saved = cleanIntent(intent);
        if (Object.keys(saved).length > 0) {
            const { error: intentError } = await supabase.auth.admin.updateUserById(user.id, {
                user_metadata: { ...user.user_metadata, ...saved },
            });
            if (intentError) console.error('[COMPLETE-SIGNUP] Could not save sign-up choices:', intentError.status);
        }

        // Send welcome email (background)
        waitUntil(
            sendEmail({
                to: user.email,
                ...welcomeEmail({
                    userName: sanitizedName,
                    agencyName: sanitizedAgencyName,
                    trialDays: trial.isBeta ? undefined : trial.days,
                    isBeta: trial.isBeta,
                    betaEndDate: trial.isBeta ? trial.end : undefined,
                }),
            }).catch(() => { /* logged inside sendEmail */ })
        );

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('[COMPLETE-SIGNUP] Error:', error instanceof Error ? error.message : 'Unknown');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
