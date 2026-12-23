import { NextRequest, NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { findLogin, readEmailRequest } from '@/lib/auth/email-request';
import { sendVerificationEmail } from '@/lib/auth/verification-email';
import { createServiceClient } from '@/lib/supabase/server';

async function resend(email: string): Promise<void> {
    const admin = createServiceClient();
    const login = await findLogin(admin, email);
    // Client portal users are left out: they are invited by their agency, with white-label email
    if (!login || login.profile.client_id || login.user.email_confirmed_at) return;

    await sendVerificationEmail(admin, { email: login.user.email, userName: login.profile.full_name || 'there' });
}

export async function POST(request: NextRequest) {
    const email = await readEmailRequest(request, 'resend-verification');
    if (email instanceof NextResponse) return email;

    // Everything that depends on whether the account exists runs after the
    // response, so neither the body nor the timing gives it away.
    waitUntil(resend(email).catch((err) => {
        console.error('Resend verification error:', err instanceof Error ? err.message : 'Unknown error');
    }));

    return NextResponse.json({
        success: true,
        message: 'If that account still needs verifying, we sent a new link.',
    });
}
