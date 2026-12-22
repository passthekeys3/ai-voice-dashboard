import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { loadCallAnalytics } from '@/lib/analytics/calls';
import { ServiceError } from '@/lib/service-error';

export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Use RLS-aware client — all queries are already scoped by agency_id
        const supabase = await createClient();

        const { searchParams } = new URL(request.url);
        const clientId = searchParams.get('client_id');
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

        if (!isAgencyAdmin(user) && user.profile.client_id) {
            agentsQuery = agentsQuery.eq('client_id', user.profile.client_id);
        }

        const { data: agents } = await agentsQuery;

        // Non-admins can only filter by their own client
        if (clientId && !isAgencyAdmin(user) && user.profile.client_id && clientId !== user.profile.client_id) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const data = await loadCallAnalytics(supabase, {
            agents: agents ?? [],
            clientId,
            start: startDate,
            end: endDate,
        });
        return NextResponse.json({ data });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error fetching analytics:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
