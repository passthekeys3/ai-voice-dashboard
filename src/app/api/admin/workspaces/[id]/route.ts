import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { isPlatformAdmin } from '@/lib/admin';
import { withErrorHandling } from '@/lib/api/response';
import { createServiceClient } from '@/lib/supabase/server';
import { isValidUuid, safeParseJson } from '@/lib/validation';

/**
 * PATCH /api/admin/workspaces/[id] - Retire a workspace: nobody uses it from then on.
 * There is no way back, because the workspace may hold a customer's agents and calls.
 */
export const PATCH = withErrorHandling(async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
) => {
    const user = await getCurrentUser();
    if (!user || !isPlatformAdmin(user.email)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { id } = await params;
    if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });

    const body = await safeParseJson(request);
    if (body instanceof NextResponse) return body;
    if (body.status !== 'retired') return NextResponse.json({ error: 'status must be "retired"' }, { status: 400 });

    const { data, error } = await createServiceClient()
        .from('retell_workspaces')
        .update({ status: 'retired' })
        .eq('id', id)
        .select('id')
        .maybeSingle();
    if (error) {
        console.error('Could not retire workspace:', error.code);
        return NextResponse.json({ error: 'Could not retire the workspace' }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    return NextResponse.json({ data });
});
