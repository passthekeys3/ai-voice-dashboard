import type { SupabaseClient } from '@supabase/supabase-js';
import { sendEmail } from '@/lib/email/send';
import { verifyEmail } from '@/lib/email/templates';

/**
 * Email an existing, unconfirmed user a one-time link to /confirm.
 * Only call this for a user that exists: a magiclink for an unknown address
 * creates an account. Returns false if the link or the email failed.
 */
export async function sendVerificationEmail(
    admin: SupabaseClient,
    { email, userName }: { email: string; userName: string }
): Promise<boolean> {
    try {
        // generateLink sends nothing itself. 'magiclink' needs no password
        // (unlike 'signup'), and verifying its token confirms the email.
        const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
        const hashedToken = data?.properties?.hashed_token;
        if (error || !hashedToken) {
            console.error('Failed to generate verification link:', error?.status || 'no token');
            return false;
        }

        // From configuration, never from a request header, so the link can't be redirected.
        const appUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://buildvoiceai.com').replace(/\/$/, '');
        const verifyUrl = `${appUrl}/confirm?${new URLSearchParams({ token_hash: hashedToken, type: 'email', next: '/' })}`;

        return await sendEmail({ to: email, ...verifyEmail({ userName, verifyUrl }) });
    } catch (err) {
        console.error('Verification email error:', err instanceof Error ? err.message : 'Unknown error');
        return false;
    }
}
