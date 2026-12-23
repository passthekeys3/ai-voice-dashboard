import { NextRequest } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import {
    unauthorized,
    forbidden,
    badRequest,
    apiSuccess,
    databaseError,
    withErrorHandling,
} from '@/lib/api/response';
import { permissionsProblem } from '@/lib/permissions';
import { isValidUuid } from '@/lib/validation';
import type { ClientPermissions } from '@/types';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// PATCH /api/agencies/[id]/permissions - Update agency default permissions
export const PATCH = withErrorHandling(async (
    request: NextRequest,
    context?: RouteParams
) => {
    const user = await getCurrentUser();
    if (!user) {
        return unauthorized();
    }

    if (!isAgencyAdmin(user)) {
        return forbidden();
    }

    const { id: agencyId } = await context!.params;
    if (!isValidUuid(agencyId)) {
        return badRequest('Invalid ID format');
    }

    // Verify user belongs to this agency
    if (user.agency.id !== agencyId) {
        return forbidden();
    }

    const body = await request.json();
    const { permissions } = body as { permissions: ClientPermissions };

    const problem = permissionsProblem(permissions);
    if (problem) return badRequest(problem);

    // Service client: users can't write agencies directly; the role check above and the id filter scope this
    const supabase = createServiceClient();

    const { data, error } = await supabase
        .from('agencies')
        .update({
            default_client_permissions: permissions,
            updated_at: new Date().toISOString(),
        })
        .eq('id', agencyId)
        .select('id, default_client_permissions')
        .single();

    if (error) {
        return databaseError(error);
    }

    return apiSuccess(data);
});
