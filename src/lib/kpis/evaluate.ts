/**
 * Evaluate custom KPI definitions against a list of calls.
 *
 * Pure functions: no I/O, so every rule here is covered by unit tests. The caller loads
 * calls for the current period and the period before it; this module does the math.
 */

import type { CustomKpi, KpiField, KpiFilters } from './definition';

/** The slice of a call row the evaluator needs. */
export interface KpiCall {
    agent_id: string;
    started_at: string;
    status: string | null;
    direction: string | null;
    sentiment: string | null;
    duration_seconds: number | null;
    cost_cents: number | null;
    call_score: number | null;
    conversion_score: number | null;
    summary?: string | null;
    /** `calls.metadata.ai_analysis`, when AI analysis ran for the call. */
    ai_analysis?: { call_outcome?: unknown; lead_score?: unknown } | null;
}

export interface KpiChange {
    /** Direction of the move versus the previous period. */
    direction: 'up' | 'down' | 'flat';
    /** 'points' for percentage KPIs (percentage-point change), 'percent' otherwise. */
    kind: 'points' | 'percent';
    /** Absolute size of the move, rounded to one decimal. */
    amount: number;
}

export interface KpiResult {
    kpi: CustomKpi;
    /** null when the KPI has nothing to average (no matching calls with that field). */
    value: number | null;
    /** Calls that matched the KPI's filters in the current period. */
    matched: number;
    /** All calls in scope for the current period. */
    total: number;
    change: KpiChange | null;
}

function finiteNumber(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Numeric value of a KPI field for one call, or null when the call has none. */
export function fieldValue(call: KpiCall, field: KpiField): number | null {
    switch (field) {
        case 'duration_minutes': {
            const s = finiteNumber(call.duration_seconds);
            return s === null ? null : s / 60;
        }
        case 'cost': {
            const c = finiteNumber(call.cost_cents);
            return c === null ? null : c / 100;
        }
        case 'call_score':
            return finiteNumber(call.call_score);
        case 'conversion_score':
            return finiteNumber(call.conversion_score);
        case 'lead_score':
            return finiteNumber(call.ai_analysis?.lead_score);
    }
}

/** True when a call satisfies every filter that is set. Unset filters match everything. */
export function matchesFilters(call: KpiCall, filters: KpiFilters): boolean {
    if (filters.statuses?.length && !filters.statuses.includes(call.status as never)) return false;
    if (filters.direction && call.direction !== filters.direction) return false;
    if (filters.sentiments?.length && !filters.sentiments.includes(call.sentiment as never)) return false;
    if (filters.agent_ids?.length && !filters.agent_ids.includes(call.agent_id)) return false;

    if (filters.outcomes?.length) {
        const outcome = call.ai_analysis?.call_outcome;
        if (typeof outcome !== 'string' || !filters.outcomes.includes(outcome as never)) return false;
    }

    const duration = finiteNumber(call.duration_seconds);
    if (filters.min_duration_seconds !== undefined && (duration === null || duration < filters.min_duration_seconds)) {
        return false;
    }
    if (filters.max_duration_seconds !== undefined && (duration === null || duration > filters.max_duration_seconds)) {
        return false;
    }

    if (filters.min_call_score !== undefined) {
        const score = finiteNumber(call.call_score);
        if (score === null || score < filters.min_call_score) return false;
    }

    if (filters.summary_contains) {
        const summary = call.summary;
        if (typeof summary !== 'string' || !summary.toLowerCase().includes(filters.summary_contains.toLowerCase())) {
            return false;
        }
    }

    return true;
}

interface RawValue {
    value: number | null;
    matched: number;
    total: number;
}

function rawValue(kpi: CustomKpi, calls: KpiCall[]): RawValue {
    const matched = calls.filter((c) => matchesFilters(c, kpi.filters));

    switch (kpi.metric) {
        case 'count':
            return { value: matched.length, matched: matched.length, total: calls.length };
        case 'percentage':
            return {
                value: calls.length === 0 ? 0 : (matched.length / calls.length) * 100,
                matched: matched.length,
                total: calls.length,
            };
        case 'average':
        case 'sum': {
            if (!kpi.field) return { value: null, matched: matched.length, total: calls.length };
            const values = matched
                .map((c) => fieldValue(c, kpi.field as KpiField))
                .filter((v): v is number => v !== null);
            if (kpi.metric === 'sum') {
                return { value: values.reduce((a, b) => a + b, 0), matched: matched.length, total: calls.length };
            }
            return {
                value: values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length,
                matched: matched.length,
                total: calls.length,
            };
        }
    }
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Compare a value to the previous period. Returns null when there is nothing to compare. */
export function computeChange(
    metric: CustomKpi['metric'],
    current: number | null,
    previous: number | null,
): KpiChange | null {
    if (current === null || previous === null) return null;

    if (metric === 'percentage') {
        const diff = round1(current - previous);
        return { kind: 'points', direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat', amount: Math.abs(diff) };
    }

    // A percent change from zero is undefined, so show no change rather than "infinity".
    if (previous === 0) return null;
    const pct = round1(((current - previous) / previous) * 100);
    return { kind: 'percent', direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat', amount: Math.abs(pct) };
}

/**
 * Evaluate one KPI. `previousCalls` is optional; without it no change is reported
 * (used for the "all time" range, which has no previous period).
 */
export function evaluateKpi(kpi: CustomKpi, calls: KpiCall[], previousCalls?: KpiCall[]): KpiResult {
    const current = rawValue(kpi, calls);
    const previous = previousCalls ? rawValue(kpi, previousCalls) : null;

    // Don't compare against an empty previous period; "up from nothing" says nothing useful.
    const comparable = previous !== null && previous.total > 0;

    return {
        kpi,
        value: current.value,
        matched: current.matched,
        total: current.total,
        change: comparable ? computeChange(kpi.metric, current.value, previous.value) : null,
    };
}

/** Split calls into the current period and the equally long period before it. */
export function splitPeriods(
    calls: KpiCall[],
    start: Date,
    end: Date,
): { current: KpiCall[]; previous: KpiCall[] } {
    const lengthMs = end.getTime() - start.getTime();
    const previousStart = start.getTime() - lengthMs;
    const current: KpiCall[] = [];
    const previous: KpiCall[] = [];

    for (const call of calls) {
        const t = new Date(call.started_at).getTime();
        if (Number.isNaN(t)) continue;
        if (t >= start.getTime() && t <= end.getTime()) current.push(call);
        else if (t >= previousStart && t < start.getTime()) previous.push(call);
    }
    return { current, previous };
}

/** Human-readable value, e.g. "42", "37.5%", "3.2 min", "$12.40". */
export function formatKpiValue(kpi: Pick<CustomKpi, 'metric' | 'field'>, value: number | null): string {
    if (value === null) return '—';

    if (kpi.metric === 'count') return Math.round(value).toLocaleString('en-US');
    if (kpi.metric === 'percentage') return `${round1(value)}%`;

    switch (kpi.field) {
        case 'duration_minutes':
            return `${round1(value)} min`;
        case 'cost':
            return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        default:
            return kpi.metric === 'sum'
                ? Math.round(value).toLocaleString('en-US')
                : round1(value).toString();
    }
}
