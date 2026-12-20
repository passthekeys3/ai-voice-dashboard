/**
 * Custom KPI definitions.
 *
 * A KPI is a declarative description of a number to show on the Analytics page:
 * a metric (count / percentage / average / sum), an optional numeric field, and filters
 * that choose which calls count. Definitions are validated here and evaluated by
 * `evaluate.ts`; nothing user-supplied is ever executed as code or SQL.
 */

import { z } from 'zod';

export const KPI_METRICS = ['count', 'percentage', 'average', 'sum'] as const;
export type KpiMetric = (typeof KPI_METRICS)[number];

export const KPI_FIELDS = ['duration_minutes', 'cost', 'call_score', 'lead_score', 'conversion_score'] as const;
export type KpiField = (typeof KPI_FIELDS)[number];

/** Same outcomes the AI call analysis can produce (see lib/analysis/call-analyzer.ts). */
export const KPI_OUTCOMES = [
    'appointment_booked',
    'info_requested',
    'objection_raised',
    'callback_requested',
    'sale_completed',
    'no_outcome',
] as const;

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

export const OUTCOME_LABELS: Record<(typeof KPI_OUTCOMES)[number], string> = {
    appointment_booked: 'Appointment booked',
    info_requested: 'Info requested',
    objection_raised: 'Objection raised',
    callback_requested: 'Callback requested',
    sale_completed: 'Sale completed',
    no_outcome: 'No outcome',
};

const uuid = z.string().uuid();

export const kpiFiltersSchema = z
    .object({
        statuses: z.array(z.enum(KPI_STATUSES)).max(KPI_STATUSES.length).optional(),
        direction: z.enum(KPI_DIRECTIONS).optional(),
        sentiments: z.array(z.enum(KPI_SENTIMENTS)).max(KPI_SENTIMENTS.length).optional(),
        outcomes: z.array(z.enum(KPI_OUTCOMES)).max(KPI_OUTCOMES.length).optional(),
        agent_ids: z.array(uuid).max(50).optional(),
        min_duration_seconds: z.number().int().min(0).max(86_400).optional(),
        max_duration_seconds: z.number().int().min(0).max(86_400).optional(),
        min_call_score: z.number().min(0).max(100).optional(),
        /** Case-insensitive match against the call summary. */
        summary_contains: z.string().trim().min(1).max(80).optional(),
    })
    .strict()
    .refine(
        (f) =>
            f.min_duration_seconds === undefined ||
            f.max_duration_seconds === undefined ||
            f.min_duration_seconds <= f.max_duration_seconds,
        { message: 'Minimum duration cannot be greater than maximum duration' },
    );

export type KpiFilters = z.infer<typeof kpiFiltersSchema>;

const baseKpiShape = {
    name: z.string().trim().min(1, 'Name is required').max(60),
    description: z.string().trim().max(200).nullish(),
    /** null = agency-wide (every client), uuid = one client only. */
    client_id: uuid.nullish(),
    metric: z.enum(KPI_METRICS),
    field: z.enum(KPI_FIELDS).nullish(),
    filters: kpiFiltersSchema.default({}),
};

function fieldMatchesMetric(v: { metric: KpiMetric; field?: KpiField | null }): boolean {
    const needsField = v.metric === 'average' || v.metric === 'sum';
    return needsField === Boolean(v.field);
}

const FIELD_MESSAGE = 'Average and total need a field; count and percentage must not have one';

export const kpiInputSchema = z
    .object(baseKpiShape)
    .refine(fieldMatchesMetric, { message: FIELD_MESSAGE, path: ['field'] });

export type KpiInput = z.infer<typeof kpiInputSchema>;

/** Partial update: everything optional, but metric/field must stay consistent when both given. */
export const kpiUpdateSchema = z
    .object({
        name: baseKpiShape.name.optional(),
        description: baseKpiShape.description,
        client_id: baseKpiShape.client_id,
        metric: baseKpiShape.metric.optional(),
        field: baseKpiShape.field,
        filters: kpiFiltersSchema.optional(),
    })
    .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export type KpiUpdate = z.infer<typeof kpiUpdateSchema>;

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

/** KPIs whose numbers expose spend; hidden from users who can't see costs. */
export function kpiUsesCost(kpi: Pick<CustomKpi, 'metric' | 'field'>): boolean {
    return kpi.field === 'cost';
}

/** Parse stored filters defensively; a corrupt row yields no filters rather than a crash. */
export function parseStoredFilters(raw: unknown): KpiFilters {
    const parsed = kpiFiltersSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : {};
}
