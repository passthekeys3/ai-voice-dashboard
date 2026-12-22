import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getOwnAccount } from '@/lib/assistants/account';
import { describeDestination, isAuthorizationId } from '@/lib/assistants/consent';
import { isAgencyAdmin } from '@/lib/auth';
import { createAuthClient } from '@/lib/supabase/server';

const bodySchema = z.object({
    authorization_id: z.string().refine(isAuthorizationId),
    action: z.enum(['approve', 'deny']),
});

const EXPIRED = 'This request has expired. Go back to your AI assistant and connect again.';

// POST /api/assistants/consent - Approve or decline an AI assistant's request
export async function POST(request: NextRequest) {
    try {
        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return NextResponse.json({ error: EXPIRED }, { status: 400 });
        const { authorization_id: id, action } = parsed.data;

        const supabase = await createAuthClient();
        const account = await getOwnAccount(supabase);
        if (typeof account === 'string') return NextResponse.json({ error: 'Sign in again to continue.' }, { status: 401 });
        if (action === 'approve' && !isAgencyAdmin(account)) {
            return NextResponse.json({ error: 'AI assistants can only connect to agency accounts.' }, { status: 403 });
        }

        const { data, error } = action === 'approve'
            ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
            : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
        if (error || !data) {
            if (error?.status && error.status >= 400 && error.status < 500 && error.status !== 429) {
                return NextResponse.json({ error: EXPIRED }, { status: 400 });
            }
            console.error('Assistant consent failed:', error?.code ?? error?.status ?? 'no response');
            return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 502 });
        }
        if (!describeDestination(data.redirect_url)) return NextResponse.json({ error: EXPIRED }, { status: 400 });
        return NextResponse.json({ redirect_url: data.redirect_url });
    } catch (error) {
        console.error('Assistant consent error:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
    }
}
