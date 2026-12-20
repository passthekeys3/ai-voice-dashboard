/**
 * Check that the clients and agents a KPI points at belong to the caller's agency.
 * Shared by the create and update routes so a KPI can never reference another
 * agency's data.
 */

import type { KpiFilters } from './definition';

interface Queryable {
    from: (table: string) => {
        select: (columns: string) => {
            eq: (column: string, value: string) => {
                in: (column: string, values: string[]) => PromiseLike<{ data: { id: string }[] | null; error: unknown }>;
            };
        };
    };
}

export async function validateKpiReferences(
    supabase: unknown,
    agencyId: string,
    refs: { client_id?: string | null; filters?: KpiFilters },
): Promise<string | null> {
    const db = supabase as Queryable;

    if (refs.client_id) {
        const { data, error } = await db
            .from('clients')
            .select('id')
            .eq('agency_id', agencyId)
            .in('id', [refs.client_id]);
        if (error || !data || data.length !== 1) return 'Client not found';
    }

    const agentIds = refs.filters?.agent_ids;
    if (agentIds?.length) {
        const unique = Array.from(new Set(agentIds));
        const { data, error } = await db
            .from('agents')
            .select('id')
            .eq('agency_id', agencyId)
            .in('id', unique);
        if (error || !data || data.length !== unique.length) return 'One or more agents were not found';
    }

    return null;
}
