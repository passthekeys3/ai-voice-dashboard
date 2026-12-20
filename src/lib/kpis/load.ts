/**
 * Everything an analytics page needs to show custom KPIs, in one call.
 *
 * Used by both the agency Analytics page and the client portal's Analytics page so the
 * two behave identically. It must be called with a service-role client: client users have
 * no row-level-security access to KPI definitions, so definitions are read here, on the
 * server, and only the KPIs that apply to the viewer are returned.
 *
 * A failure (for example the table not existing yet) never throws: the rest of the page
 * keeps working and the KPI section is simply empty.
 */

import type { createServiceClient } from '@/lib/supabase/server';
import { computeKpis, toCustomKpi, visibleKpis } from './compute';
import { MAX_KPIS_PER_AGENCY, type CustomKpi } from './definition';
import type { KpiResult } from './evaluate';

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface LoadKpisParams {
    supabase: ServiceClient;
    agencyId: string;
    /** Whether the agency's plan includes custom KPIs. When false nothing is read. */
    featureEnabled: boolean;
    /** The client being viewed, if any. Agency-wide KPIs always apply. */
    clientId?: string;
    /** Agents the viewer may see. */
    agentIds: string[];
    /** Period length in days; null for all time. */
    days: number | null;
    /** Whether the viewer may see spend; cost-based KPIs are hidden otherwise. */
    canSeeCosts: boolean;
}

export interface LoadedKpis {
    /** Every KPI the agency has defined (for the admin's manager). */
    allKpis: CustomKpi[];
    /** Computed values for the KPIs that apply to this view. */
    results: KpiResult[];
    truncated: boolean;
}

const EMPTY: LoadedKpis = { allKpis: [], results: [], truncated: false };

export async function loadKpisForView(params: LoadKpisParams): Promise<LoadedKpis> {
    if (!params.featureEnabled) return EMPTY;

    try {
        const { data: rows, error } = await params.supabase
            .from('custom_kpis')
            .select('*')
            .eq('agency_id', params.agencyId)
            .order('position', { ascending: true })
            .order('created_at', { ascending: true })
            .limit(MAX_KPIS_PER_AGENCY);

        if (error) {
            console.error('Custom KPI definitions failed to load:', error.code);
            return EMPTY;
        }

        const allKpis = (rows ?? []).map((r) => toCustomKpi(r as Record<string, unknown>));

        // Agency-wide KPIs always apply; a client's own KPIs only when that client is in view.
        const applicable = visibleKpis(
            allKpis.filter((k) => k.client_id === null || k.client_id === params.clientId),
            params.canSeeCosts,
        );

        const { results, truncated } = await computeKpis({
            supabase: params.supabase,
            kpis: applicable,
            agentIds: params.agentIds,
            clientId: params.clientId,
            days: params.days && params.days > 0 ? params.days : null,
        });

        return { allKpis, results, truncated };
    } catch (error) {
        console.error('Custom KPIs failed to load:', error instanceof Error ? error.message : 'Unknown error');
        return EMPTY;
    }
}
