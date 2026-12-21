/**
 * Headline numbers for the monthly client report. Pure: the caller loads the calls.
 */

export interface ReportCall {
    started_at: string;
    status: string | null;
    direction: string | null;
    sentiment: string | null;
    duration_seconds: number | null;
}

export interface ReportChange {
    previous: number | null;
    /** Percent change versus previous; null when previous is 0 or unknown. */
    pctChange: number | null;
}

export interface ReportRateChange {
    previous: number | null;
    /** Percentage-point difference versus previous; null when previous is unknown. */
    pointChange: number | null;
}

export interface ReportStats {
    totalCalls: number;
    completedCalls: number;
    /** 0-100, null when there were no calls. */
    completionRate: number | null;
    totalMinutes: number;
    /** Completed calls only; null when none have a duration. */
    avgDurationSeconds: number | null;
    /** Percent of calls with a known sentiment that were positive; null when none are known. */
    positiveShare: number | null;
    inbound: number;
    outbound: number;
    busiestWeekday: string | null;
    changes: {
        totalCalls: ReportChange;
        totalMinutes: ReportChange;
        completionRate: ReportRateChange;
    };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type CoreStats = Omit<ReportStats, 'changes'>;

function duration(call: ReportCall): number | null {
    const d = call.duration_seconds;
    return typeof d === 'number' && Number.isFinite(d) && d >= 0 ? d : null;
}

function coreStats(calls: ReportCall[]): CoreStats {
    const totalCalls = calls.length;
    const completed = calls.filter((c) => c.status === 'completed');

    let totalSeconds = 0;
    for (const c of calls) totalSeconds += duration(c) ?? 0;

    const completedDurations = completed.map(duration).filter((d): d is number => d !== null);
    const avgDurationSeconds = completedDurations.length === 0
        ? null
        : Math.round(completedDurations.reduce((a, b) => a + b, 0) / completedDurations.length);

    let known = 0;
    let positive = 0;
    for (const c of calls) {
        const s = c.sentiment?.trim().toLowerCase();
        if (s === 'positive' || s === 'neutral' || s === 'negative') {
            known++;
            if (s === 'positive') positive++;
        }
    }

    const perDay = new Array<number>(7).fill(0);
    for (const c of calls) {
        const t = new Date(c.started_at).getTime();
        if (!Number.isNaN(t)) perDay[new Date(t).getUTCDay()]++;
    }
    const max = Math.max(...perDay);
    const busiestWeekday = totalCalls === 0 || max === 0 ? null : WEEKDAYS[perDay.indexOf(max)];

    return {
        totalCalls,
        completedCalls: completed.length,
        completionRate: totalCalls === 0 ? null : Math.round((completed.length / totalCalls) * 100),
        totalMinutes: Math.round(totalSeconds / 60),
        avgDurationSeconds,
        positiveShare: known === 0 ? null : Math.round((positive / known) * 100),
        inbound: calls.filter((c) => c.direction === 'inbound').length,
        outbound: calls.filter((c) => c.direction === 'outbound').length,
        busiestWeekday,
    };
}

function pct(current: number, previous: number | null): number | null {
    if (previous === null || previous === 0) return null;
    return Math.round(((current - previous) / previous) * 100);
}

export function computeReportStats(current: ReportCall[], previous: ReportCall[]): ReportStats {
    const cur = coreStats(current);
    const prev = coreStats(previous);
    // With no calls last month there is nothing to compare against.
    const hasPrev = prev.totalCalls > 0;

    return {
        ...cur,
        changes: {
            totalCalls: {
                previous: hasPrev ? prev.totalCalls : null,
                pctChange: hasPrev ? pct(cur.totalCalls, prev.totalCalls) : null,
            },
            totalMinutes: {
                previous: hasPrev ? prev.totalMinutes : null,
                pctChange: hasPrev ? pct(cur.totalMinutes, prev.totalMinutes) : null,
            },
            completionRate: {
                previous: prev.completionRate,
                pointChange:
                    cur.completionRate !== null && prev.completionRate !== null
                        ? cur.completionRate - prev.completionRate
                        : null,
            },
        },
    };
}
