import { NextRequest, NextResponse } from 'next/server';
import { withAgency } from '@/lib/auth';
import { applyEmailChange, clearPendingEmail, parseLink, resolveLink } from '@/lib/auth/login-email';
import { changedMessage, loginEmailIdentity, sendLoginEmail } from '@/lib/email/login-email';
import { createServiceClient } from '@/lib/supabase/server';
import type { Profile } from '@/types';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * POST /api/auth/change-email/confirm - Use a link from one of the emails.
 * The signed link is the proof, so it works signed out. POST only: mail scanners open links.
 */
export async function POST(request: NextRequest) {
    try {
        const link = parseLink(await request.json().catch(() => null) ?? {});
        const admin = createServiceClient();
        const found = link && await resolveLink(admin, link);
        if (!link || !found) return fail('This link has expired or was already used.', 400);
        const { user, pending } = found;

        if (link.action === 'cancel') {
            return await clearPendingEmail(admin, user.id)
                ? NextResponse.json({ status: 'cancelled' })
                : fail('Something went wrong. Please try again.', 500);
        }

        const { data: profile } = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle();
        const account = profile && await withAgency(user.id, user.email, profile as Profile);
        if (!account) return fail('This account no longer exists.', 400);

        const result = await applyEmailChange(admin, user, pending.to);
        if (result === 'taken') return fail('An account with this email already exists.', 409);
        if (result === 'failed') return fail('Something went wrong. Please try again.', 500);

        const identity = loginEmailIdentity(account);
        const told = await sendLoginEmail(identity, user.email, changedMessage(identity, { to: pending.to }));
        if (!told) console.error('Login email changed but the old address was not told:', user.id);
        return NextResponse.json({ status: 'changed', email: pending.to });
    } catch (error) {
        console.error('Login email confirm error:', error instanceof Error ? error.message : 'Unknown error');
        return fail('Something went wrong. Please try again.', 500);
    }
}
