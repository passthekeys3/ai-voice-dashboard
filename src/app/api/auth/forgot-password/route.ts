import { NextRequest, NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { withAgency } from '@/lib/auth';
import { findLogin, readEmailRequest } from '@/lib/auth/email-request';
import { loginEmailIdentity, resetPasswordMessage, sendLoginEmail } from '@/lib/email/login-email';
import { createServiceClient } from '@/lib/supabase/server';

async function sendReset(email: string): Promise<void> {
    const admin = createServiceClient();
    const login = await findLogin(admin, email);
    const account = login && await withAgency(login.user.id, login.user.email, login.profile);
    if (!account) return;

    // Sends nothing itself. Supabase's own reset email can't carry an agency's brand, and its
    // built-in sender only delivers to the project team unless custom SMTP is set up.
    const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: account.email });
    const token = data?.properties?.hashed_token;
    if (error || !token) {
        console.error('Failed to generate password reset link:', error?.code ?? error?.status ?? 'no token');
        return;
    }

    const identity = loginEmailIdentity(account);
    const url = `${identity.portalUrl}/confirm?${new URLSearchParams({ token_hash: token, type: 'recovery', next: '/reset-password' })}`;
    await sendLoginEmail(identity, account.email, resetPasswordMessage(identity, { url })); // logs its own failures
}

// POST /api/auth/forgot-password - Email a link to choose a new password
export async function POST(request: NextRequest) {
    const email = await readEmailRequest(request, 'forgot-password');
    if (email instanceof NextResponse) return email;

    // After the response, so neither the body nor the timing shows whether the account exists
    waitUntil(sendReset(email).catch((err) => {
        console.error('Password reset error:', err instanceof Error ? err.message : 'Unknown error');
    }));
    return NextResponse.json({ success: true });
}
