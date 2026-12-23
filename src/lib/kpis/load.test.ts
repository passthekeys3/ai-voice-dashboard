import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadKpisForView } from './load';

const AGENCY = 'agency-1';
const CLIENT_A = 'client-a';
const CLIENT_B = 'client-b';

function kpiRow(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id,
        agency_id: AGENCY,
        client_id: null,
        name: id,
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

function callRow() {
    return {
        agent_id: 'a1',
        started_at: new Date().toISOString(),
        status: 'completed',
        direction: 'inbound',
        sentiment: 'positive',
        duration_seconds: 60,
        cost_cents: 250,
        call_score: 80,
        conversion_score: null,
        ai_analysis: null,
    };
}

/** Fake Supabase serving KPI definitions from `kpis` and calls from `calls`. */
function fakeSupabase(opts: { kpis?: Record<string, unknown>[]; kpiError?: { code: string } | null; throwOnKpis?: boolean }) {
    const queried: { table: string; filters: unknown[][] }[] = [];
    const client = {
        from: (table: string) => {
            const entry = { table, filters: [] as unknown[][] };
            queried.push(entry);
            const chain: Record<string, unknown> = {};
            for (const m of ['select', 'in', 'gte', 'lte', 'order', 'limit', 'range', 'eq']) {
                chain[m] = (...args: unknown[]) => {
                    entry.filters.push([m, ...args]);
                    return chain;
                };
            }
            chain.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
                if (table === 'custom_kpis') {
                    if (opts.throwOnKpis) return Promise.reject(new Error('boom')).then(ok, bad);
                    return Promise.resolve({ data: opts.kpiError ? null : opts.kpis ?? [], error: opts.kpiError ?? null }).then(ok, bad);
                }
                return Promise.resolve({ data: [callRow(), callRow()], error: null }).then(ok, bad);
            };
            return chain;
        },
    };
    return { client: client as never, queried };
}

const base = { agencyId: AGENCY, agentIds: ['a1'], days: 30, canSeeCosts: true, featureEnabled: true };

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('loadKpisForView', () => {
    it('reads nothing when the plan does not include custom KPIs', async () => {
        const { client, queried } = fakeSupabase({ kpis: [kpiRow('k1')] });
        const out = await loadKpisForView({ ...base, supabase: client, featureEnabled: false, clientId: CLIENT_A });
        expect(out).toEqual({ allKpis: [], results: [], truncated: false });
        expect(queried).toHaveLength(0);
    });

    it('queries definitions for the caller\'s agency only', async () => {
        const { client, queried } = fakeSupabase({ kpis: [] });
        await loadKpisForView({ ...base, supabase: client });
        const defs = queried.find((q) => q.table === 'custom_kpis');
        expect(defs?.filters).toContainEqual(['eq', 'agency_id', AGENCY]);
    });

    it('shows agency-wide KPIs plus only the viewed client\'s own KPIs', async () => {
        const { client } = fakeSupabase({
            kpis: [
                kpiRow('wide'),
                kpiRow('mine', { client_id: CLIENT_A }),
                kpiRow('theirs', { client_id: CLIENT_B }),
            ],
        });
        const out = await loadKpisForView({ ...base, supabase: client, clientId: CLIENT_A });
        expect(out.results.map((r) => r.kpi.id).sort()).toEqual(['mine', 'wide']);
        expect(out.allKpis).toHaveLength(3); // the admin's manager still lists everything
    });

    it('with no client in view, shows only agency-wide KPIs', async () => {
        const { client } = fakeSupabase({
            kpis: [kpiRow('wide'), kpiRow('mine', { client_id: CLIENT_A })],
        });
        const out = await loadKpisForView({ ...base, supabase: client });
        expect(out.results.map((r) => r.kpi.id)).toEqual(['wide']);
    });

    it('hides cost-based KPIs from viewers without cost access', async () => {
        const kpis = [kpiRow('plain'), kpiRow('spend', { metric: 'sum', field: 'cost' })];

        const hidden = await loadKpisForView({ ...base, supabase: fakeSupabase({ kpis }).client, canSeeCosts: false });
        expect(hidden.results.map((r) => r.kpi.id)).toEqual(['plain']);

        const shown = await loadKpisForView({ ...base, supabase: fakeSupabase({ kpis }).client, canSeeCosts: true });
        expect(shown.results.map((r) => r.kpi.id).sort()).toEqual(['plain', 'spend']);
    });

    it('computes values from the viewer\'s calls', async () => {
        const { client } = fakeSupabase({ kpis: [kpiRow('wide')] });
        const out = await loadKpisForView({ ...base, supabase: client });
        expect(out.results[0].value).toBe(2);
    });

    it('returns an empty result, not an error, when definitions fail to load', async () => {
        const { client } = fakeSupabase({ kpiError: { code: '42P01' } });
        await expect(loadKpisForView({ ...base, supabase: client })).resolves.toEqual({
            allKpis: [],
            results: [],
            truncated: false,
        });
    });

    it('returns an empty result when the query throws', async () => {
        const { client } = fakeSupabase({ throwOnKpis: true });
        await expect(loadKpisForView({ ...base, supabase: client })).resolves.toEqual({
            allKpis: [],
            results: [],
            truncated: false,
        });
    });
});
