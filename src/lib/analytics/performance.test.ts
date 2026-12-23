import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { averageScore, completedRate, loadDailyCalls, loadPerformance, NO_CALLS, parsePeriod } from './performance';

const now = new Date('2026-12-22T15:00:00Z');
const db = (data: unknown, error: unknown = null) => {
    const rpc = vi.fn(async () => ({ data, error }));
    return { client: { rpc } as unknown as SupabaseClient, rpc };
};
const row = (period: string, client_id: string | null, calls: number, extra = {}) => ({
    period, client_id, calls, completed: calls, seconds: calls * 60, cost_cents: calls * 10,
    analyzed: 0, booked: 0, scored: 0, score_total: 0, ...extra,
});

describe('parsePeriod', () => {
    it('compares with the period of the same length before it', () => {
        const p = parsePeriod('7', now);
        expect(p.since.toISOString()).toBe('2026-12-15T15:00:00.000Z');
        expect(p.previousSince?.toISOString()).toBe('2026-12-08T15:00:00.000Z');
    });

    it.each([undefined, '', 'abc', '-5', '99999'])('falls back to 30 days for %s', (value) => {
        expect(parsePeriod(value, now).days).toBe(30);
    });

    it('has nothing to compare all time with', () => {
        expect(parsePeriod('all', now)).toMatchObject({ days: null, previousSince: null });
    });
});

describe('loadPerformance', () => {
    it('adds clients up and keeps the two periods apart', async () => {
        const { client } = db([
            row('current', 'a', 10, { scored: 2, score_total: 150 }), row('current', null, 5), row('previous', 'a', 4),
        ]);
        const result = await loadPerformance(client, { agentIds: ['x'], period: parsePeriod('30', now) });
        expect(result.current).toMatchObject({ calls: 15, seconds: 900, costCents: 150 });
        expect(result.previous?.calls).toBe(4);
        expect(result.byClient.find((c) => c.clientId === 'a')).toMatchObject({ current: { calls: 10 }, previous: { calls: 4 } });
        expect(averageScore(result.current)).toBe(75);
        expect(NO_CALLS.calls).toBe(0);
    });

    it('fails rather than showing zeros', async () => {
        const { client } = db(null, { code: '42883' });
        await expect(loadPerformance(client, { agentIds: ['x'], period: parsePeriod('30', now) })).rejects.toThrow('42883');
    });

    it('never asks for calls without an agent list', async () => {
        const { client, rpc } = db([]);
        await loadPerformance(client, { agentIds: [], period: parsePeriod('30', now) });
        expect(rpc).not.toHaveBeenCalled();
    });

    it('has no rate or score without calls', () => {
        expect(completedRate(NO_CALLS)).toBeNull();
        expect(averageScore(NO_CALLS)).toBeNull();
    });
});

describe('loadDailyCalls', () => {
    it('ends today in the agency timezone, not UTC', async () => {
        const late = new Date('2026-12-22T02:00:00Z'); // still the 21st in New York
        const { client } = db([{ call_date: '2026-12-20', call_count: 3 }]);
        const days = await loadDailyCalls(client, {
            agentIds: ['x'], period: parsePeriod('7', late), timeZone: 'America/New_York', now: late,
        });
        expect(days.at(-1)).toEqual({ date: '2026-12-21', count: 0 });
        expect(days.at(-2)).toEqual({ date: '2026-12-20', count: 3 });
        expect(days[0].date).toBe('2026-12-14');
    });

    it('starts all time at the first call and has no gaps over a clock change', async () => {
        const { client } = db([{ call_date: '2026-10-30', call_count: 1 }]);
        const days = await loadDailyCalls(client, {
            agentIds: ['x'], period: parsePeriod('all', now), timeZone: 'America/New_York', now,
        });
        expect(days).toHaveLength(54);
        expect(new Set(days.map((d) => d.date)).size).toBe(54);
    });
});
