import { describe, it, expect } from 'vitest';
import { getSampleDashboardData } from './sample-data';

const NOW = new Date('2026-12-20T15:30:00Z');

describe('getSampleDashboardData', () => {
    it('is deterministic for the same input', () => {
        expect(getSampleDashboardData(NOW)).toEqual(getSampleDashboardData(new Date(NOW)));
    });

    it('returns 30 distinct consecutive days ending today', () => {
        const { callVolume } = getSampleDashboardData(NOW);
        expect(callVolume).toHaveLength(30);
        expect(new Set(callVolume.map((r) => r.date)).size).toBe(30);
        expect(callVolume[29].date).toBe('2026-12-20');
        for (let i = 1; i < 30; i++) {
            const diff = Date.parse(callVolume[i].date) - Date.parse(callVolume[i - 1].date);
            expect(diff).toBe(24 * 60 * 60 * 1000);
        }
    });

    it('stays consecutive across a DST change', () => {
        const { callVolume } = getSampleDashboardData(new Date('2026-03-15T12:00:00Z'), 'America/New_York');
        expect(new Set(callVolume.map((r) => r.date)).size).toBe(30);
        expect(callVolume[29].date).toBe('2026-03-15');
    });

    it('has totals that match the volume and are plausible', () => {
        const { stats, callVolume } = getSampleDashboardData(NOW);
        expect(stats.calls).toBe(callVolume.reduce((s, r) => s + r.count, 0));
        expect(callVolume.every((r) => r.count > 0)).toBe(true);
        expect(stats.seconds / 60).toBeGreaterThan(stats.calls);
        expect(stats.costCents).toBeGreaterThan(0);
        expect(stats.completed).toBeLessThanOrEqual(stats.calls);
        expect(stats.booked).toBeLessThan(stats.completed);
    });

    it('returns about five fictional calls, newest first, with 555-01xx numbers', () => {
        const { recentCalls } = getSampleDashboardData(NOW);
        expect(recentCalls).toHaveLength(5);
        const times = recentCalls.map((c) => Date.parse(c.started_at));
        expect([...times].sort((a, b) => b - a)).toEqual(times);
        expect(times.every((t) => t <= NOW.getTime())).toBe(true);
        for (const c of recentCalls) {
            expect(c.id.startsWith('sample-')).toBe(true);
            expect(c.agents.name.startsWith('Sample ')).toBe(true);
            for (const n of [c.from_number, c.to_number]) {
                expect(n).toMatch(/555-01\d\d$/);
            }
            expect(c.cost_cents).toBeGreaterThan(0);
        }
    });
});
