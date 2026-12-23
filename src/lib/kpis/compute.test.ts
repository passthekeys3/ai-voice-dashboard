import { describe, it, expect } from 'vitest';
import { computeKpis, toCustomKpi, toKpiCall, visibleKpis, KPI_CALL_LIMIT } from './compute';
import type { CustomKpi } from './definition';

function kpi(overrides: Partial<CustomKpi> = {}): CustomKpi {
    return {
        id: 'k1',
        agency_id: 'ag1',
        client_id: null,
        name: 'Calls',
        description: null,
        metric: 'count',
        field: null,
        filters: {},
        position: 0,
        created_at: '',
        updated_at: '',
        ...overrides,
    };
}

/** Fake Supabase that records the query and returns canned rows. */
function fakeSupabase(rows: Record<string, unknown>[], error: { code: string } | null = null) {
    const log: { method: string; args: unknown[] }[] = [];
    const chain: Record<string, unknown> = {};
    let range: [number, number] = [0, rows.length];
    chain.range = (from: number, to: number) => {
        range = [from, Math.min(to + 1, from + 1000)];
        return chain;
    };
    for (const m of ['select', 'in', 'gte', 'lte', 'order', 'limit', 'eq']) {
        chain[m] = (...args: unknown[]) => {
            log.push({ method: m, args });
            return chain;
        };
    }
    chain.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve({ data: error ? null : rows.slice(...range), error }).then(ok, bad);
    return { client: { from: () => chain } as never, log };
}

const NOW = new Date('2026-12-19T12:00:00Z');

function row(daysAgo: number, extra: Record<string, unknown> = {}) {
    const d = new Date(NOW.getTime() - daysAgo * 86_400_000);
    return {
        agent_id: 'a1',
        started_at: d.toISOString(),
        status: 'completed',
        direction: 'inbound',
        sentiment: 'positive',
        duration_seconds: 60,
        cost_cents: 100,
        call_score: 80,
        conversion_score: null,
        ai_analysis: null,
        ...extra,
    };
}

describe('toCustomKpi', () => {
    it('tolerates corrupt filters', () => {
        const k = toCustomKpi({ id: 'x', agency_id: 'a', metric: 'count', filters: { direction: 'sideways' } });
        expect(k.filters).toEqual({});
    });
});

describe('toKpiCall', () => {
    it('keeps a valid ai_analysis object and drops anything else', () => {
        expect(toKpiCall({ ai_analysis: { lead_score: 5 } }).ai_analysis).toEqual({ lead_score: 5 });
        expect(toKpiCall({ ai_analysis: 'junk' }).ai_analysis).toBeNull();
        expect(toKpiCall({}).ai_analysis).toBeNull();
    });
});

describe('visibleKpis', () => {
    const cost = kpi({ id: 'c', metric: 'sum', field: 'cost' });
    const plain = kpi({ id: 'p' });

    it('hides cost KPIs from viewers who cannot see costs', () => {
        expect(visibleKpis([cost, plain], false).map((k) => k.id)).toEqual(['p']);
    });
    it('shows everything to viewers who can', () => {
        expect(visibleKpis([cost, plain], true)).toHaveLength(2);
    });
});

describe('computeKpis', () => {
    it('does no work without KPIs or agents', async () => {
        const { client, log } = fakeSupabase([]);
        expect(await computeKpis({ supabase: client, kpis: [], agentIds: ['a1'], days: 30, now: NOW })).toEqual({
            results: [],
            truncated: false,
        });
        expect(await computeKpis({ supabase: client, kpis: [kpi()], agentIds: [], days: 30, now: NOW })).toEqual({
            results: [],
            truncated: false,
        });
        expect(log).toHaveLength(0);
    });

    it('scopes to the given agents and client, and loads the previous period too', async () => {
        const { client, log } = fakeSupabase([]);
        await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1', 'a2'], clientId: 'c1', days: 30, now: NOW });

        expect(log.find((o) => o.method === 'in')?.args).toEqual(['agent_id', ['a1', 'a2']]);
        expect(log.find((o) => o.method === 'eq')?.args).toEqual(['client_id', 'c1']);

        const from = new Date(String(log.find((o) => o.method === 'gte')?.args[1])).getTime();
        const daysBack = (NOW.getTime() - from) / 86_400_000;
        expect(daysBack).toBeGreaterThan(59);
        expect(daysBack).toBeLessThan(62);
    });

    it('does not filter by client when none is given', async () => {
        const { client, log } = fakeSupabase([]);
        await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: 7, now: NOW });
        expect(log.some((o) => o.method === 'eq')).toBe(false);
    });

    it('selects summary only when a KPI needs it', async () => {
        const a = fakeSupabase([]);
        await computeKpis({ supabase: a.client, kpis: [kpi()], agentIds: ['a1'], days: 7, now: NOW });
        expect(String(a.log.find((o) => o.method === 'select')?.args[0])).not.toContain('summary');

        const b = fakeSupabase([]);
        await computeKpis({
            supabase: b.client,
            kpis: [kpi({ filters: { summary_contains: 'refund' } })],
            agentIds: ['a1'],
            days: 7,
            now: NOW,
        });
        expect(String(b.log.find((o) => o.method === 'select')?.args[0])).toContain('summary');
    });

    it('counts only the current period and reports change against the previous one', async () => {
        // 30-day window: 3 calls inside, 1 call in the 30 days before it
        const rows = [row(1), row(5), row(20), row(40)];
        const { client } = fakeSupabase(rows);
        const { results } = await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: 30, now: NOW });

        expect(results[0].value).toBe(3);
        expect(results[0].change).toEqual({ kind: 'percent', direction: 'up', amount: 200 });
    });

    it('uses all calls and reports no change for the all-time range', async () => {
        const rows = [row(1), row(100), row(400)];
        const { client, log } = fakeSupabase(rows);
        const { results } = await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: null, now: NOW });

        expect(results[0].value).toBe(3);
        expect(results[0].change).toBeNull();
        expect(String(log.find((o) => o.method === 'gte')?.args[1])).toMatch(/^1970/);
    });

    it('flags truncation when the row cap is reached', async () => {
        const rows = Array.from({ length: KPI_CALL_LIMIT }, () => row(1));
        const { client } = fakeSupabase(rows);
        const out = await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: 30, now: NOW });
        expect(out.truncated).toBe(true);
    });

    it('counts every call when there are more than one request can return', async () => {
        const { client } = fakeSupabase(Array.from({ length: 2300 }, () => row(1)));
        const out = await computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: 30, now: NOW });
        expect(out.results[0].value).toBe(2300);
        expect(out.truncated).toBe(false);
    });

    it('throws a generic error when the query fails, without leaking details', async () => {
        const { client } = fakeSupabase([], { code: '42P01' });
        const spy = (await import('vitest')).vi.spyOn(console, 'error').mockImplementation(() => {});
        await expect(
            computeKpis({ supabase: client, kpis: [kpi()], agentIds: ['a1'], days: 30, now: NOW }),
        ).rejects.toThrow('Failed to load calls for KPIs');
        spy.mockRestore();
    });
});
