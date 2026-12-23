import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { loadCallAnalytics } from '@/lib/analytics/calls';
import { createCallsReader } from '@/lib/calls/client-view';
import { getUserPermissions } from '@/lib/permissions';
import { ServiceError } from '@/lib/service-error';

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Clients see their own analytics, and only when the agency switched them on
        const isStaff = isAgencyAdmin(user);
        const permissions = getUserPermissions(user);
        if (!isStaff && (!user.client || !permissions.show_analytics)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }
        const supabase = await createCallsReader(user);

        const { searchParams } = new URL(request.url);
        const requestedClientId = searchParams.get('client_id');
        const clientId = isStaff ? requestedClientId : user.client!.id;
        // Validate and bound days parameter (1-365)
        let days = parseInt(searchParams.get('days') || '30');
        if (isNaN(days) || days < 1) days = 1;
        if (days > 365) days = 365;

        // Calculate date range
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - days);

        // Get agents for this agency with their names in a single query
        // This avoids the N+1 query problem by fetching agent names upfront
        // Non-admin client users only see their own client's agents
        let agentsQuery = supabase
            .from('agents')
            .select('id, name')
            .eq('agency_id', user.agency.id);

        if (!isStaff) {
            agentsQuery = agentsQuery.eq('client_id', user.client!.id);
        }

        const { data: agents } = await agentsQuery;

        // Non-admins can only filter by their own client
        if (requestedClientId && requestedClientId !== clientId) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const data = await loadCallAnalytics(supabase, {
            agents: agents ?? [],
            clientId,
            start: startDate,
            end: endDate,
        });
        return NextResponse.json({ data: permissions.show_costs ? data : { ...data, total_cost: undefined } });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error fetching analytics:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
