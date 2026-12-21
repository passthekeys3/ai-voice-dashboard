/**
 * Reporting periods for the monthly client report. Everything is UTC so a month means
 * the same thing wherever the cron runs.
 */

export interface ReportPeriod {
    /** First instant of the previous calendar month (UTC). */
    start: Date;
    /** First instant of the current month (UTC); exclusive end of the period. */
    end: Date;
    /** First instant of the month before the previous one, for the month-over-month comparison. */
    prevStart: Date;
    /** e.g. 'December 2026' */
    label: string;
    /** e.g. '2026-12-01'; stored in client_report_sends.period_start */
    periodStart: string;
    /** Name of the month before the previous one, e.g. 'November' */
    prevMonthName: string;
}

/** Days of the month (UTC) on which reports may go out. The cron runs daily; the send log prevents repeats. */
export const SEND_WINDOW_LAST_DAY = 5;

export function previousMonthPeriod(now: Date): ReportPeriod {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const end = new Date(Date.UTC(year, month, 1));
    const start = new Date(Date.UTC(year, month - 1, 1));
    const prevStart = new Date(Date.UTC(year, month - 2, 1));
    return {
        start,
        end,
        prevStart,
        label: start.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
        periodStart: start.toISOString().slice(0, 10),
        prevMonthName: prevStart.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }),
    };
}

export function isInSendWindow(now: Date): boolean {
    const day = now.getUTCDate();
    return day >= 1 && day <= SEND_WINDOW_LAST_DAY;
}
