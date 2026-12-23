/**
 * Load calls once and evaluate every applicable custom KPI against them.
 *
 * One query serves all KPIs for the page: columns are the union of what the KPIs need,
 * and the previous period is fetched in the same query so each KPI can show its change.
 */

import type { createServiceClient } from '@/lib/supabase/server';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { kpiUsesCost, parseStoredFilters } from './definition';
import type { CustomKpi } from './options';
import { evaluateKpi, splitPeriods, type KpiCall, type KpiResult } from './evaluate';

type ServiceClient = ReturnType<typeof createServiceClient>;

/** Hard cap on rows read per page load; the most recent calls win when it is hit. */
export const KPI_CALL_LIMIT = 50_000;

export interface ComputeKpisParams {
    supabase: ServiceClient;
    kpis: CustomKpi[];
    /** Agents the viewer may see (already scoped to the agency / client). */
    agentIds: string[];
    /** Restrict to one client's calls (agency staff filtering, or a client user). */
    clientId?: string;
    /** Length of the period in days; null = all time (no previous-period comparison). */
    days: number | null;
    now?: Date;
}

export interface ComputeKpisOutput {
    results: KpiResult[];
    /** True when the row cap was hit, so numbers cover only the most recent calls. */
    truncated: boolean;
}

/** Normalise a raw database row into the shape the evaluator expects. */
export function toKpiCall(row: Record<string, unknown>): KpiCall {
    const ai = row.ai_analysis;
    return {
        agent_id: String(row.agent_id ?? ''),
        started_at: String(row.started_at ?? ''),
        status: (row.status as string | null) ?? null,
        direction: (row.direction as string | null) ?? null,
        sentiment: (row.sentiment as string | null) ?? null,
        duration_seconds: (row.duration_seconds as number | null) ?? null,
        cost_cents: (row.cost_cents as number | null) ?? null,
        call_score: (row.call_score as number | null) ?? null,
        conversion_score: (row.conversion_score as number | null) ?? null,
        summary: (row.summary as string | null) ?? null,
        ai_analysis: ai && typeof ai === 'object' ? (ai as KpiCall['ai_analysis']) : null,
    };
}

/** Normalise a raw `custom_kpis` row, tolerating corrupt filters. */
export function toCustomKpi(row: Record<string, unknown>): CustomKpi {
    return {
        id: String(row.id),
        agency_id: String(row.agency_id),
        client_id: (row.client_id as string | null) ?? null,
        name: String(row.name ?? ''),
        description: (row.description as string | null) ?? null,
        metric: row.metric as CustomKpi['metric'],
        field: (row.field as CustomKpi['field']) ?? null,
        filters: parseStoredFilters(row.filters),
        position: Number(row.position ?? 0),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? ''),
    };
}

/**
 * Drop KPIs the viewer must not see. Viewers without cost access never get KPIs that
 * total or average spend.
 */
export function visibleKpis(kpis: CustomKpi[], canSeeCosts: boolean): CustomKpi[] {
    return canSeeCosts ? kpis : kpis.filter((k) => !kpiUsesCost(k));
}

export async function computeKpis(params: ComputeKpisParams): Promise<ComputeKpisOutput> {
    const { supabase, kpis, agentIds, clientId, days } = params;
    if (kpis.length === 0 || agentIds.length === 0) return { results: [], truncated: false };

    const now = params.now ?? new Date();
    const end = new Date(now);
    end.setUTCHours(23, 59, 59, 999);

    let start: Date | null = null;
    let fetchFrom = '1970-01-01T00:00:00Z';
    if (days) {
        // Same window the rest of the Analytics page uses: `days` back from now.
        start = new Date(now);
        start.setDate(start.getDate() - days);
        // Also load the previous period of the same length for the change indicator.
        fetchFrom = new Date(start.getTime() - (end.getTime() - start.getTime())).toISOString();
    }

    const needsSummary = kpis.some((k) => k.filters.summary_contains);
    const columns = [
        'agent_id',
        'started_at',
        'status',
        'direction',
        'sentiment',
        'duration_seconds',
        'cost_cents',
        'call_score',
        'conversion_score',
        ...(needsSummary ? ['summary'] : []),
        'ai_analysis:metadata->ai_analysis',
    ].join(',');

    const { data, error } = await fetchAll<Record<string, unknown>>((from, to) => {
        let query = supabase
            .from('calls')
            .select(columns)
            .in('agent_id', agentIds)
            .gte('started_at', fetchFrom)
            .lte('started_at', end.toISOString());
        if (clientId) query = query.eq('client_id', clientId);
        return query.order('started_at', { ascending: false }).order('id').range(from, to);
    }, KPI_CALL_LIMIT);
    if (error) {
        console.error('KPI calls query error:', error.code);
        throw new Error('Failed to load calls for KPIs');
    }

    const rows = data.map(toKpiCall);
    const truncated = rows.length >= KPI_CALL_LIMIT;

    const { current, previous } = start ? splitPeriods(rows, start, end) : { current: rows, previous: undefined };

    return {
        results: kpis.map((kpi) => evaluateKpi(kpi, current, previous)),
        truncated,
    };
}
