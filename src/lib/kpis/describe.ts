/**
 * Plain-English description of a KPI definition, e.g.
 * "Share of calls where the outcome is appointment booked and the call is inbound".
 * Shown in the KPI manager and as the fallback subtitle on KPI cards.
 */

import { OUTCOME_LABELS, type CustomKpi, type KpiFilters, type KpiField } from './definition';

const FIELD_NOUN: Record<KpiField, string> = {
    duration_minutes: 'call duration (minutes)',
    cost: 'call cost',
    call_score: 'call score',
    lead_score: 'lead score',
    conversion_score: 'conversion score',
};

function list(items: string[]): string {
    if (items.length <= 1) return items.join('');
    return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

function formatSeconds(s: number): string {
    if (s >= 60 && s % 60 === 0) return `${s / 60} min`;
    return `${s}s`;
}

export function describeFilters(filters: KpiFilters): string[] {
    const parts: string[] = [];

    if (filters.statuses?.length) parts.push(`the status is ${list(filters.statuses.map((s) => s.replace('_', ' ')))}`);
    if (filters.direction) parts.push(`the call is ${filters.direction}`);
    if (filters.sentiments?.length) parts.push(`the sentiment is ${list(filters.sentiments)}`);
    if (filters.outcomes?.length) {
        parts.push(`the outcome is ${list(filters.outcomes.map((o) => OUTCOME_LABELS[o].toLowerCase()))}`);
    }
    if (filters.min_duration_seconds !== undefined) {
        parts.push(`it lasts at least ${formatSeconds(filters.min_duration_seconds)}`);
    }
    if (filters.max_duration_seconds !== undefined) {
        parts.push(`it lasts at most ${formatSeconds(filters.max_duration_seconds)}`);
    }
    if (filters.min_call_score !== undefined) parts.push(`the call score is at least ${filters.min_call_score}`);
    if (filters.summary_contains) parts.push(`the summary mentions "${filters.summary_contains}"`);
    if (filters.agent_ids?.length) {
        parts.push(`it is handled by ${filters.agent_ids.length === 1 ? '1 selected agent' : `${filters.agent_ids.length} selected agents`}`);
    }

    return parts;
}

export function describeKpi(kpi: Pick<CustomKpi, 'metric' | 'field' | 'filters'>): string {
    let subject: string;
    switch (kpi.metric) {
        case 'count':
            subject = 'Number of calls';
            break;
        case 'percentage':
            subject = 'Share of calls';
            break;
        case 'average':
            subject = `Average ${kpi.field ? FIELD_NOUN[kpi.field] : 'value'}`;
            break;
        case 'sum':
            subject = `Total ${kpi.field ? FIELD_NOUN[kpi.field] : 'value'}`;
            break;
    }

    const conditions = describeFilters(kpi.filters);
    if (conditions.length === 0) {
        return kpi.metric === 'average' || kpi.metric === 'sum' ? `${subject} across all calls` : `${subject} (all calls)`;
    }
    const where = conditions.length === 1 ? conditions[0] : `${conditions.slice(0, -1).join(', ')} and ${conditions[conditions.length - 1]}`;
    return `${subject} where ${where}`;
}
