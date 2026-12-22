import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getOwnAccount } from '@/lib/assistants/account';
import {
    clearPendingEmail, emailInUse, linkUrl, normalizeLoginEmail, setPendingEmail,
} from '@/lib/auth/login-email';
import { confirmMessage, loginEmailIdentity, requestedMessage, sendLoginEmail } from '@/lib/email/login-email';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { createAuthClient, createServiceClient } from '@/lib/supabase/server';

const HOUR_MS = 60 * 60 * 1000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Check a password without touching the caller's cookies. The extra session is ended again. */
async function checkPassword(email: string, password: string): Promise<'ok' | 'wrong' | 'unavailable'> {
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
        auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
        if (error.code === 'invalid_credentials') return 'wrong';
        console.error('Password check failed:', error.code ?? error.status);
        return 'unavailable';
    }
    await client.auth.signOut({ scope: 'local' });
    return 'ok';
}

// POST /api/auth/change-email - Ask to change the signed-in person's own login email
export async function POST(request: NextRequest) {
    try {
        const authClient = await createAuthClient();
        const { data: { user } } = await authClient.auth.getUser();
        const account = user?.email ? await getOwnAccount(authClient) : 'signed_out';
        if (!user?.email || typeof account === 'string') return fail('Sign in again to continue.', 401);

        const body = await request.json().catch(() => null);
        const to = normalizeLoginEmail(body?.email);
        const password: unknown = body?.password;
        if (!to) return fail('Enter a valid email address.', 400);
        if (to === user.email.toLowerCase()) return fail('That is already your login email.', 400);
        if (typeof password !== 'string' || !password || password.length > 200) return fail('Enter your current password.', 400);

        const limit = { windowMs: HOUR_MS, maxRequests: 5 };
        const [byUser, byTarget] = await Promise.all([
            checkSharedRateLimit(`login-email:user:${user.id}`, limit),
            checkSharedRateLimit(`login-email:to:${to}`, limit),
        ]);
        if (!byUser.allowed || !byTarget.allowed) return fail('Too many tries. Wait an hour and try again.', 429);

        const checked = await checkPassword(user.email, password);
        if (checked === 'wrong') return fail('That password is not right.', 400);
        if (checked === 'unavailable') return fail('We could not check your password. Please try again.', 502);

        const admin = createServiceClient();
        if (await emailInUse(admin, to, user.id)) return fail('An account with this email already exists.', 409);

        const pending = await setPendingEmail(admin, user.id, to);
        if (!pending) return fail('Something went wrong. Please try again.', 500);

        const identity = loginEmailIdentity(account);
        const link = (action: 'confirm' | 'cancel') => linkUrl(identity.portalUrl, action, user.id, pending.id);
        // Warn the current address first: without that notice the change shouldn't be possible
        const sent = await sendLoginEmail(identity, user.email, requestedMessage(identity, { to, url: link('cancel') }))
            && await sendLoginEmail(identity, to, confirmMessage(identity, { from: user.email, url: link('confirm') }));
        if (!sent) {
            await clearPendingEmail(admin, user.id);
            return fail('We could not send the confirmation email. Please try again.', 502);
        }
        return NextResponse.json({ pending: to });
    } catch (error) {
        console.error('Login email request error:', error instanceof Error ? error.message : 'Unknown error');
        return fail('Something went wrong. Please try again.', 500);
    }
}

// DELETE /api/auth/change-email - Cancel the change waiting to be confirmed
export async function DELETE() {
    try {
        const { data: { user } } = await (await createAuthClient()).auth.getUser();
        if (!user) return fail('Sign in again to continue.', 401);
        if (!await clearPendingEmail(createServiceClient(), user.id)) return fail('Something went wrong. Please try again.', 500);
        return NextResponse.json({ pending: null });
    } catch (error) {
        console.error('Login email cancel error:', error instanceof Error ? error.message : 'Unknown error');
        return fail('Something went wrong. Please try again.', 500);
    }
}
