import { describe, it, expect } from 'vitest';
import {
    kpiInputSchema,
    kpiUpdateSchema,
    kpiFiltersSchema,
    parseStoredFilters,
    kpiUsesCost,
} from './definition';
import type { CustomKpi } from './options';
import {
    evaluateKpi,
    matchesFilters,
    fieldValue,
    computeChange,
    splitPeriods,
    formatKpiValue,
    type KpiCall,
} from './evaluate';

const A1 = '11111111-1111-4111-8111-111111111111';
const A2 = '22222222-2222-4222-8222-222222222222';

function call(overrides: Partial<KpiCall> = {}): KpiCall {
    return {
        agent_id: A1,
        started_at: '2026-12-10T12:00:00Z',
        status: 'completed',
        direction: 'inbound',
        sentiment: 'positive',
        duration_seconds: 120,
        cost_cents: 50,
        call_score: 80,
        conversion_score: 60,
        summary: 'Caller booked a dental cleaning',
        ai_analysis: { call_outcome: 'appointment_booked', lead_score: 90 },
        ...overrides,
    };
}

function kpi(overrides: Partial<CustomKpi> = {}): CustomKpi {
    return {
        id: 'k1',
        agency_id: 'ag1',
        client_id: null,
        name: 'Test',
        description: null,
        metric: 'count',
        field: null,
        filters: {},
        position: 0,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
        ...overrides,
    };
}

describe('kpiInputSchema', () => {
    it('accepts a count KPI with filters', () => {
        const r = kpiInputSchema.safeParse({
            name: 'Appointments booked',
            metric: 'count',
            filters: { outcomes: ['appointment_booked'] },
        });
        expect(r.success).toBe(true);
    });

    it('requires a field for average and sum', () => {
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'average' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'sum' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'average', field: 'call_score' }).success).toBe(true);
    });

    it('rejects a field on count and percentage', () => {
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'count', field: 'cost' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'percentage', field: 'cost' }).success).toBe(false);
    });

    it('rejects empty, whitespace-only and overlong names', () => {
        expect(kpiInputSchema.safeParse({ name: '', metric: 'count' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: '   ', metric: 'count' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'a'.repeat(61), metric: 'count' }).success).toBe(false);
    });

    it('rejects unknown metrics, fields and filter keys', () => {
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'median' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'sum', field: 'sql' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'count', filters: { raw_sql: '1=1' } }).success).toBe(false);
    });

    it('rejects a non-uuid client_id', () => {
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'count', client_id: 'abc' }).success).toBe(false);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'count', client_id: A1 }).success).toBe(true);
        expect(kpiInputSchema.safeParse({ name: 'x', metric: 'count', client_id: null }).success).toBe(true);
    });

    it('defaults filters to an empty object', () => {
        const r = kpiInputSchema.parse({ name: 'x', metric: 'count' });
        expect(r.filters).toEqual({});
    });
});

describe('kpiFiltersSchema', () => {
    it('rejects min duration above max duration', () => {
        expect(kpiFiltersSchema.safeParse({ min_duration_seconds: 60, max_duration_seconds: 30 }).success).toBe(false);
        expect(kpiFiltersSchema.safeParse({ min_duration_seconds: 30, max_duration_seconds: 30 }).success).toBe(true);
    });

    it('rejects invalid enum values, scores and agent ids', () => {
        expect(kpiFiltersSchema.safeParse({ statuses: ['done'] }).success).toBe(false);
        expect(kpiFiltersSchema.safeParse({ min_call_score: 101 }).success).toBe(false);
        expect(kpiFiltersSchema.safeParse({ min_call_score: -1 }).success).toBe(false);
        expect(kpiFiltersSchema.safeParse({ agent_ids: ['not-a-uuid'] }).success).toBe(false);
    });

    it('rejects empty or overlong summary keywords', () => {
        expect(kpiFiltersSchema.safeParse({ summary_contains: '' }).success).toBe(false);
        expect(kpiFiltersSchema.safeParse({ summary_contains: 'x'.repeat(81) }).success).toBe(false);
    });
});

describe('kpiUpdateSchema', () => {
    it('rejects an empty update', () => {
        expect(kpiUpdateSchema.safeParse({}).success).toBe(false);
    });
    it('accepts a partial update', () => {
        expect(kpiUpdateSchema.safeParse({ name: 'Renamed' }).success).toBe(true);
    });
});

describe('parseStoredFilters', () => {
    it('returns filters for valid data', () => {
        expect(parseStoredFilters({ direction: 'inbound' })).toEqual({ direction: 'inbound' });
    });
    it('returns no filters for corrupt data instead of throwing', () => {
        expect(parseStoredFilters({ direction: 'sideways' })).toEqual({});
        expect(parseStoredFilters('nonsense')).toEqual({});
        expect(parseStoredFilters(null)).toEqual({});
    });
});

describe('kpiUsesCost', () => {
    it('is true only for cost-based KPIs', () => {
        expect(kpiUsesCost({ metric: 'sum', field: 'cost' })).toBe(true);
        expect(kpiUsesCost({ metric: 'average', field: 'call_score' })).toBe(false);
        expect(kpiUsesCost({ metric: 'count', field: null })).toBe(false);
    });
});

describe('fieldValue', () => {
    it('converts units and reads nested lead score', () => {
        const c = call();
        expect(fieldValue(c, 'duration_minutes')).toBe(2);
        expect(fieldValue(c, 'cost')).toBe(0.5);
        expect(fieldValue(c, 'call_score')).toBe(80);
        expect(fieldValue(c, 'conversion_score')).toBe(60);
        expect(fieldValue(c, 'lead_score')).toBe(90);
    });
    it('returns null for missing or non-numeric values', () => {
        const c = call({ duration_seconds: null, ai_analysis: { lead_score: 'high' } });
        expect(fieldValue(c, 'duration_minutes')).toBeNull();
        expect(fieldValue(c, 'lead_score')).toBeNull();
        expect(fieldValue(call({ ai_analysis: null }), 'lead_score')).toBeNull();
    });
});

describe('matchesFilters', () => {
    it('matches everything when no filters are set', () => {
        expect(matchesFilters(call(), {})).toBe(true);
    });

    it('combines filters with AND', () => {
        const filters = { statuses: ['completed' as const], direction: 'inbound' as const };
        expect(matchesFilters(call(), filters)).toBe(true);
        expect(matchesFilters(call({ direction: 'outbound' }), filters)).toBe(false);
        expect(matchesFilters(call({ status: 'failed' }), filters)).toBe(false);
    });

    it('matches any of several values within one filter', () => {
        const f = { sentiments: ['positive' as const, 'neutral' as const] };
        expect(matchesFilters(call({ sentiment: 'neutral' }), f)).toBe(true);
        expect(matchesFilters(call({ sentiment: 'negative' }), f)).toBe(false);
        expect(matchesFilters(call({ sentiment: null }), f)).toBe(false);
    });

    it('filters by AI outcome and excludes calls without analysis', () => {
        const f = { outcomes: ['appointment_booked' as const] };
        expect(matchesFilters(call(), f)).toBe(true);
        expect(matchesFilters(call({ ai_analysis: { call_outcome: 'no_outcome' } }), f)).toBe(false);
        expect(matchesFilters(call({ ai_analysis: null }), f)).toBe(false);
    });

    it('filters by agent', () => {
        expect(matchesFilters(call(), { agent_ids: [A1] })).toBe(true);
        expect(matchesFilters(call(), { agent_ids: [A2] })).toBe(false);
    });

    it('applies duration bounds inclusively and excludes unknown durations', () => {
        expect(matchesFilters(call({ duration_seconds: 60 }), { min_duration_seconds: 60 })).toBe(true);
        expect(matchesFilters(call({ duration_seconds: 59 }), { min_duration_seconds: 60 })).toBe(false);
        expect(matchesFilters(call({ duration_seconds: 300 }), { max_duration_seconds: 300 })).toBe(true);
        expect(matchesFilters(call({ duration_seconds: 301 }), { max_duration_seconds: 300 })).toBe(false);
        expect(matchesFilters(call({ duration_seconds: null }), { min_duration_seconds: 0 })).toBe(false);
    });

    it('applies the minimum call score', () => {
        expect(matchesFilters(call({ call_score: 70 }), { min_call_score: 70 })).toBe(true);
        expect(matchesFilters(call({ call_score: 69 }), { min_call_score: 70 })).toBe(false);
        expect(matchesFilters(call({ call_score: null }), { min_call_score: 0 })).toBe(false);
    });

    it('matches summary keywords case-insensitively', () => {
        expect(matchesFilters(call(), { summary_contains: 'DENTAL' })).toBe(true);
        expect(matchesFilters(call(), { summary_contains: 'plumber' })).toBe(false);
        expect(matchesFilters(call({ summary: null }), { summary_contains: 'dental' })).toBe(false);
    });

    it('treats regex characters in keywords literally', () => {
        expect(matchesFilters(call({ summary: 'costs $5 (approx)' }), { summary_contains: '$5 (approx)' })).toBe(true);
        expect(matchesFilters(call({ summary: 'abc' }), { summary_contains: '.*' })).toBe(false);
    });
});

describe('evaluateKpi', () => {
    const calls = [
        call({ duration_seconds: 60, call_score: 50, ai_analysis: { call_outcome: 'appointment_booked', lead_score: 80 } }),
        call({ duration_seconds: 180, call_score: 90, ai_analysis: { call_outcome: 'no_outcome', lead_score: 40 } }),
        call({ duration_seconds: 240, call_score: null, status: 'failed', ai_analysis: null }),
        call({ duration_seconds: 120, call_score: 70, direction: 'outbound', ai_analysis: { call_outcome: 'appointment_booked', lead_score: 100 } }),
    ];

    it('counts matching calls', () => {
        const r = evaluateKpi(kpi({ filters: { outcomes: ['appointment_booked'] } }), calls);
        expect(r.value).toBe(2);
        expect(r.matched).toBe(2);
        expect(r.total).toBe(4);
    });

    it('counts all calls when there are no filters', () => {
        expect(evaluateKpi(kpi(), calls).value).toBe(4);
    });

    it('computes a percentage of all calls in scope', () => {
        const r = evaluateKpi(kpi({ metric: 'percentage', filters: { outcomes: ['appointment_booked'] } }), calls);
        expect(r.value).toBe(50);
    });

    it('returns 0% (not NaN) when there are no calls', () => {
        const r = evaluateKpi(kpi({ metric: 'percentage' }), []);
        expect(r.value).toBe(0);
    });

    it('averages a field over matching calls, ignoring calls without that field', () => {
        // call_score values: 50, 90, (null), 70 -> average of 3 values
        const r = evaluateKpi(kpi({ metric: 'average', field: 'call_score' }), calls);
        expect(r.value).toBeCloseTo(70);
    });

    it('returns null for an average with nothing to average', () => {
        const r = evaluateKpi(kpi({ metric: 'average', field: 'call_score', filters: { statuses: ['queued'] } }), calls);
        expect(r.value).toBeNull();
    });

    it('sums a field', () => {
        // minutes: 1 + 3 + 4 + 2
        const r = evaluateKpi(kpi({ metric: 'sum', field: 'duration_minutes' }), calls);
        expect(r.value).toBe(10);
    });

    it('sums to 0 when nothing matches', () => {
        const r = evaluateKpi(kpi({ metric: 'sum', field: 'cost', filters: { statuses: ['queued'] } }), calls);
        expect(r.value).toBe(0);
    });

    it('averages lead score only across analysed calls', () => {
        const r = evaluateKpi(kpi({ metric: 'average', field: 'lead_score' }), calls);
        expect(r.value).toBeCloseTo((80 + 40 + 100) / 3);
    });

    it('reports no change when no previous period is supplied', () => {
        expect(evaluateKpi(kpi(), calls).change).toBeNull();
    });

    it('reports change versus the previous period', () => {
        const prev = [call(), call()];
        const r = evaluateKpi(kpi(), calls, prev); // 4 vs 2
        expect(r.change).toEqual({ kind: 'percent', direction: 'up', amount: 100 });
    });

    it('reports no change against an empty previous period', () => {
        expect(evaluateKpi(kpi(), calls, []).change).toBeNull();
    });
});

describe('computeChange', () => {
    it('uses percentage points for percentage KPIs', () => {
        expect(computeChange('percentage', 55, 50)).toEqual({ kind: 'points', direction: 'up', amount: 5 });
        expect(computeChange('percentage', 45, 50)).toEqual({ kind: 'points', direction: 'down', amount: 5 });
        expect(computeChange('percentage', 50, 50)).toEqual({ kind: 'points', direction: 'flat', amount: 0 });
    });

    it('uses percent change for other metrics', () => {
        expect(computeChange('count', 15, 10)).toEqual({ kind: 'percent', direction: 'up', amount: 50 });
        expect(computeChange('sum', 5, 10)).toEqual({ kind: 'percent', direction: 'down', amount: 50 });
    });

    it('returns null when a percent change would divide by zero', () => {
        expect(computeChange('count', 5, 0)).toBeNull();
    });

    it('returns null when either side is unknown', () => {
        expect(computeChange('average', null, 5)).toBeNull();
        expect(computeChange('average', 5, null)).toBeNull();
    });

    it('still reports points for percentage KPIs when previous is 0%', () => {
        expect(computeChange('percentage', 20, 0)).toEqual({ kind: 'points', direction: 'up', amount: 20 });
    });
});

describe('splitPeriods', () => {
    const start = new Date('2026-12-10T00:00:00Z');
    const end = new Date('2026-12-20T00:00:00Z'); // 10-day period

    it('separates the current period from the equally long one before it', () => {
        const inCurrent = call({ started_at: '2026-12-15T00:00:00Z' });
        const inPrevious = call({ started_at: '2026-12-02T00:00:00Z' });
        const tooOld = call({ started_at: '2026-11-01T00:00:00Z' });
        const { current, previous } = splitPeriods([inCurrent, inPrevious, tooOld], start, end);
        expect(current).toEqual([inCurrent]);
        expect(previous).toEqual([inPrevious]);
    });

    it('puts a call exactly at the boundary in the current period only', () => {
        const atStart = call({ started_at: '2026-12-10T00:00:00Z' });
        const { current, previous } = splitPeriods([atStart], start, end);
        expect(current).toHaveLength(1);
        expect(previous).toHaveLength(0);
    });

    it('ignores calls with unparseable dates', () => {
        const { current, previous } = splitPeriods([call({ started_at: 'garbage' })], start, end);
        expect(current).toHaveLength(0);
        expect(previous).toHaveLength(0);
    });
});

describe('formatKpiValue', () => {
    it('formats each metric kind', () => {
        expect(formatKpiValue({ metric: 'count', field: null }, 1234)).toBe('1,234');
        expect(formatKpiValue({ metric: 'percentage', field: null }, 37.46)).toBe('37.5%');
        expect(formatKpiValue({ metric: 'average', field: 'duration_minutes' }, 3.24)).toBe('3.2 min');
        expect(formatKpiValue({ metric: 'sum', field: 'cost' }, 12.4)).toBe('$12.40');
        expect(formatKpiValue({ metric: 'average', field: 'call_score' }, 71.26)).toBe('71.3');
        expect(formatKpiValue({ metric: 'sum', field: 'conversion_score' }, 1500)).toBe('1,500');
    });
    it('shows a dash when there is no value', () => {
        expect(formatKpiValue({ metric: 'average', field: 'call_score' }, null)).toBe('—');
    });
});

describe('describeKpi', () => {
    it('describes an unfiltered count', async () => {
        const { describeKpi } = await import('./describe');
        expect(describeKpi(kpi())).toBe('Number of calls (all calls)');
    });

    it('describes filters in plain English', async () => {
        const { describeKpi } = await import('./describe');
        const text = describeKpi(
            kpi({ metric: 'percentage', filters: { outcomes: ['appointment_booked'], direction: 'inbound' } }),
        );
        expect(text).toBe('Share of calls where the call is inbound and the outcome is appointment booked');
    });

    it('describes averages and sums with their field', async () => {
        const { describeKpi } = await import('./describe');
        expect(describeKpi(kpi({ metric: 'average', field: 'lead_score' }))).toBe('Average lead score across all calls');
        expect(describeKpi(kpi({ metric: 'sum', field: 'duration_minutes', filters: { min_duration_seconds: 120 } }))).toBe(
            'Total call duration (minutes) where it lasts at least 2 min',
        );
    });

    it('lists multiple values with "or"', async () => {
        const { describeKpi } = await import('./describe');
        expect(describeKpi(kpi({ filters: { sentiments: ['positive', 'neutral'] } }))).toBe(
            'Number of calls where the sentiment is positive or neutral',
        );
    });
});
