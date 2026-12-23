import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import {
    unauthorized,
    forbidden,
    notFound,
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

// PATCH /api/clients/[id]/permissions - Update client-specific permission overrides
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

    const { id: clientId } = await context!.params;

    if (!isValidUuid(clientId)) {
        return badRequest('Invalid ID format');
    }

    const body = await request.json();
    const { permissions } = body as { permissions: ClientPermissions | null };

    // None means the agency's defaults
    const problem = permissions == null ? null : permissionsProblem(permissions);
    if (problem) return badRequest(problem);

    const supabase = await createClient();

    // Verify client belongs to this agency
    const { data: client, error: clientError } = await supabase
        .from('clients')
        .select('id, agency_id')
        .eq('id', clientId)
        .eq('agency_id', user.agency.id)
        .single();

    if (clientError || !client) {
        return notFound('Client');
    }

    // Update client permissions (null removes override, uses agency defaults)
    const { data, error } = await supabase
        .from('clients')
        .update({
            permissions: permissions,
            updated_at: new Date().toISOString(),
        })
        .eq('id', clientId)
        .select()
        .single();

    if (error) {
        return databaseError(error);
    }

    return apiSuccess(data);
});
