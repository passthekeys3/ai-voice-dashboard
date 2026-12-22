import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/admin';
import { withErrorHandling } from '@/lib/api/response';
import { isValidUuid, safeParseJson } from '@/lib/validation';
import { ensureWorkspace } from '@/lib/providers/retell-pool';

/** POST /api/admin/workspaces/assign - Give a customer the next workspace. Platform admin only. */
export const POST = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user || !isPlatformAdmin(user.email)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await safeParseJson(request);
    if (body instanceof NextResponse) return body;
    if (typeof body.agency_id !== 'string' || !isValidUuid(body.agency_id)) {
        return NextResponse.json({ error: 'Choose a customer' }, { status: 400 });
    }

    const result = await ensureWorkspace(body.agency_id, { manual: true });
    return result.assigned
        ? NextResponse.json(result)
        : NextResponse.json({ error: result.reason }, { status: 409 });
});
