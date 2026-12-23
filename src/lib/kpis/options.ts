/**
 * What a custom KPI can be made of: the choices, their labels and the stored shape.
 * No validation library here, so the KPI form can use it without sending one to the browser.
 */

import type { KpiFilters } from './definition';

export type { KpiFilters };

export { KPI_OUTCOMES, OUTCOME_LABELS } from '@/lib/calls/outcomes';

export const KPI_METRICS = ['count', 'percentage', 'average', 'sum'] as const;
export type KpiMetric = (typeof KPI_METRICS)[number];

export const KPI_FIELDS = ['duration_minutes', 'cost', 'call_score', 'lead_score', 'conversion_score'] as const;
export type KpiField = (typeof KPI_FIELDS)[number];

export const KPI_STATUSES = ['completed', 'failed', 'in_progress', 'queued'] as const;
export const KPI_DIRECTIONS = ['inbound', 'outbound'] as const;
export const KPI_SENTIMENTS = ['positive', 'neutral', 'negative'] as const;

export const MAX_KPIS_PER_AGENCY = 20;

export const METRIC_LABELS: Record<KpiMetric, string> = {
    count: 'Number of calls',
    percentage: '% of calls',
    average: 'Average of…',
    sum: 'Total of…',
};

export const FIELD_LABELS: Record<KpiField, string> = {
    duration_minutes: 'Call duration (minutes)',
    cost: 'Call cost ($)',
    call_score: 'Call score',
    lead_score: 'Lead score (AI analysis)',
    conversion_score: 'Conversion score',
};

/** A KPI as stored in the database. */
export interface CustomKpi {
    id: string;
    agency_id: string;
    client_id: string | null;
    name: string;
    description: string | null;
    metric: KpiMetric;
    field: KpiField | null;
    filters: KpiFilters;
    position: number;
    created_at: string;
    updated_at: string;
}
