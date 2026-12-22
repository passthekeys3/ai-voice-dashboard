import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/admin';
import { withErrorHandling } from '@/lib/api/response';
import { safeParseJson } from '@/lib/validation';
import { API_KEY_MAX_LENGTH, API_KEY_PATTERN } from '@/lib/integrations/validate-integrations';
import { addWorkspace, assignToWaitingCustomers } from '@/lib/providers/retell-pool';

/** POST /api/admin/workspaces - Add a Retell workspace to the pool. Platform admin only. */
export const POST = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user || !isPlatformAdmin(user.email)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await safeParseJson(request);
    if (body instanceof NextResponse) return body;
    const label = typeof body.label === 'string' ? body.label.trim() : '';
    const apiKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';

    if (!label || label.length > 100) {
        return NextResponse.json({ error: 'Name must be 1-100 characters' }, { status: 400 });
    }
    if (!apiKey || apiKey.length > API_KEY_MAX_LENGTH || !API_KEY_PATTERN.test(apiKey)) {
        return NextResponse.json({ error: 'That does not look like a Retell API key' }, { status: 400 });
    }

    const problem = await addWorkspace(label, apiKey);
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });

    return NextResponse.json({ assigned: await assignToWaitingCustomers() });
});
