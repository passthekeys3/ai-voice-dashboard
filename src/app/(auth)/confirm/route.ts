import { NextRequest, NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createAuthClient } from '@/lib/supabase/server';

const ALLOWED_TYPES: EmailOtpType[] = ['invite', 'recovery', 'magiclink', 'email'];

/**
 * Verify an emailed one-time token on whichever host the email linked to
 * (the agency's custom domain for white-label invites), sign the user in on
 * that host, and send them on. Used by client invite emails:
 *   /confirm?token_hash=...&type=invite&next=/reset-password
 * and by signup verification emails:
 *   /confirm?token_hash=...&type=email&next=/
 */
export async function GET(request: NextRequest) {
    const { searchParams, origin } = new URL(request.url);
    const tokenHash = searchParams.get('token_hash');
    const type = searchParams.get('type') as EmailOtpType | null;
    // Prevent open redirect: only relative paths
    const rawNext = searchParams.get('next') ?? '/';
    const next = rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\') ? rawNext : '/';

    if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
        const supabase = await createAuthClient();
        const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
        if (!error) {
            return NextResponse.redirect(`${origin}${next}`);
        }
    }

    return NextResponse.redirect(`${origin}/login?error=invalid_link`);
}
