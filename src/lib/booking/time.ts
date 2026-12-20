/**
 * Time zone helpers for live booking. Business hours are in the agent's
 * time zone, but Vercel runs in UTC, so wall-clock times are converted with
 * Intl instead of Date#setHours.
 */

export interface WallDate { year: number; month: number; day: number }

/** Offset of `tz` from UTC at `instant`, in minutes (e.g. -300 for New York in winter) */
export function tzOffsetMinutes(instant: Date, tz: string): number {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(instant);
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    return Math.round((asUtc - instant.getTime()) / 60000);
}

/** The UTC instant of a wall-clock time in `tz` */
export function zonedTimeToUtc(d: WallDate, hour: number, minute: number, tz: string): Date {
    const guess = new Date(Date.UTC(d.year, d.month - 1, d.day, hour, minute));
    const offset = tzOffsetMinutes(guess, tz);
    const first = new Date(guess.getTime() - offset * 60000);
    // Second pass handles days when the offset changes (DST)
    const offset2 = tzOffsetMinutes(first, tz);
    return offset2 === offset ? first : new Date(guess.getTime() - offset2 * 60000);
}

/** Calendar date of `instant` in `tz` */
export function wallDateOf(instant: Date, tz: string): WallDate {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
    return { year: get('year'), month: get('month'), day: get('day') };
}

export function addDays(d: WallDate, n: number): WallDate {
    const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n));
    return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

/** Parse "YYYY-MM-DD" */
export function parseWallDate(s: unknown): WallDate | null {
    if (typeof s !== 'string') return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) return null;
    const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    const check = new Date(Date.UTC(d.year, d.month - 1, d.day));
    return check.getUTCMonth() + 1 === d.month && check.getUTCDate() === d.day ? d : null;
}

/** Day of week (0 = Sunday) of a wall date */
export function weekday(d: WallDate): number {
    return new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
}

/** "Tuesday, December 22 at 10:30 AM" in `tz`, for the agent to read out */
export function speakableTime(instant: Date, tz: string): string {
    const date = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' }).format(instant);
    const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(instant);
    return `${date} at ${time}`;
}

export function isValidTimeZone(tz: unknown): tz is string {
    if (typeof tz !== 'string' || !tz) return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    } catch {
        return false;
    }
}
