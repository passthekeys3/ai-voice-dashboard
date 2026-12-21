import { describe, it, expect } from 'vitest';
import { computeReportStats, type ReportCall } from './stats';

function call(over: Partial<ReportCall> = {}): ReportCall {
    return {
        started_at: '2026-11-03T10:00:00Z', // a Tuesday
        status: 'completed',
        direction: 'inbound',
        sentiment: null,
        duration_seconds: 60,
        ...over,
    };
}

describe('computeReportStats', () => {
    it('handles no calls at all', () => {
        const s = computeReportStats([], []);
        expect(s.totalCalls).toBe(0);
        expect(s.completionRate).toBeNull();
        expect(s.avgDurationSeconds).toBeNull();
        expect(s.positiveShare).toBeNull();
        expect(s.busiestWeekday).toBeNull();
        expect(s.totalMinutes).toBe(0);
        expect(s.changes.totalCalls).toEqual({ previous: null, pctChange: null });
        expect(s.changes.completionRate.pointChange).toBeNull();
    });

    it('computes completion rate as a rounded percentage', () => {
        const s = computeReportStats([call(), call(), call({ status: 'failed' })], []);
        expect(s.completedCalls).toBe(2);
        expect(s.completionRate).toBe(67);
    });

    it('averages duration over completed calls only', () => {
        const s = computeReportStats([
            call({ duration_seconds: 100 }),
            call({ duration_seconds: 200 }),
            call({ status: 'failed', duration_seconds: 5000 }),
        ], []);
        expect(s.avgDurationSeconds).toBe(150);
        expect(computeReportStats([call({ status: 'failed' })], []).avgDurationSeconds).toBeNull();
    });

    it('sums minutes across all calls and rounds', () => {
        const s = computeReportStats([call({ duration_seconds: 90 }), call({ duration_seconds: 100, status: 'failed' }), call({ duration_seconds: null })], []);
        expect(s.totalMinutes).toBe(3); // 190s = 3.17 min
    });

    it('ignores unknown sentiment and matches case-insensitively', () => {
        const s = computeReportStats([
            call({ sentiment: 'Positive' }),
            call({ sentiment: 'NEGATIVE' }),
            call({ sentiment: 'neutral' }),
            call({ sentiment: 'positive' }),
            call({ sentiment: 'Unknown' }),
            call({ sentiment: null }),
        ], []);
        expect(s.positiveShare).toBe(50); // 2 of 4 known
        expect(computeReportStats([call({ sentiment: 'Unknown' }), call()], []).positiveShare).toBeNull();
    });

    it('splits inbound and outbound and finds the busiest UTC weekday', () => {
        const s = computeReportStats([
            call({ started_at: '2026-11-03T23:59:00Z', direction: 'inbound' }), // Tue
            call({ started_at: '2026-11-10T00:01:00Z', direction: 'outbound' }), // Tue
            call({ started_at: '2026-11-04T12:00:00Z', direction: 'outbound' }), // Wed
        ], []);
        expect(s.inbound).toBe(1);
        expect(s.outbound).toBe(2);
        expect(s.busiestWeekday).toBe('Tuesday');
    });

    it('reports percent change, and null when the previous month had no calls', () => {
        const cur = [call(), call(), call()];
        const withPrev = computeReportStats(cur, [call({ duration_seconds: 120 }), call({ duration_seconds: 120 })]);
        expect(withPrev.changes.totalCalls).toEqual({ previous: 2, pctChange: 50 });
        expect(withPrev.changes.totalMinutes).toEqual({ previous: 4, pctChange: -25 });

        const noPrev = computeReportStats(cur, []);
        expect(noPrev.changes.totalCalls).toEqual({ previous: null, pctChange: null });
        expect(noPrev.changes.totalMinutes.pctChange).toBeNull();
    });

    it('gives a null percent change when previous minutes were zero', () => {
        const s = computeReportStats([call()], [call({ duration_seconds: 0 })]);
        expect(s.changes.totalMinutes).toEqual({ previous: 0, pctChange: null });
    });

    it('reports completion rate as a percentage-point difference', () => {
        const cur = [call(), call(), call(), call({ status: 'failed' })]; // 75
        const prev = [call(), call({ status: 'failed' })]; // 50
        const s = computeReportStats(cur, prev);
        expect(s.changes.completionRate).toEqual({ previous: 50, pointChange: 25 });
        const down = computeReportStats(prev, cur);
        expect(down.changes.completionRate.pointChange).toBe(-25);
    });
});
