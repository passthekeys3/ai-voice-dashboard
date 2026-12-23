/**
 * Custom KPI definitions.
 *
 * A KPI is a declarative description of a number to show on the Analytics page:
 * a metric (count / percentage / average / sum), an optional numeric field, and filters
 * that choose which calls count. Definitions are validated here and evaluated by
 * `evaluate.ts`; nothing user-supplied is ever executed as code or SQL.
 */

import { z } from 'zod';
import { KPI_OUTCOMES } from '@/lib/calls/outcomes';
import {
    KPI_DIRECTIONS,
    KPI_FIELDS,
    KPI_METRICS,
    KPI_SENTIMENTS,
    KPI_STATUSES,
    type CustomKpi,
    type KpiField,
    type KpiMetric,
} from './options';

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

/** KPIs whose numbers expose spend; hidden from users who can't see costs. */
export function kpiUsesCost(kpi: Pick<CustomKpi, 'metric' | 'field'>): boolean {
    return kpi.field === 'cost';
}

/** Parse stored filters defensively; a corrupt row yields no filters rather than a crash. */
export function parseStoredFilters(raw: unknown): KpiFilters {
    const parsed = kpiFiltersSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : {};
}
