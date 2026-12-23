/**
 * An agency's calling hours: checking a saved setting, wording it, and finding the next time a
 * call may go out. Pure functions, shared by the browser and the API.
 */

import { DEFAULT_CALLING_WINDOW, type CallingWindowConfig } from '@/types/database';
import { getNextValidCallTime, isWithinCallingWindow } from './detector';

/** Used when a phone number doesn't say where it is. */
export const FALLBACK_TIME_ZONE = 'America/New_York';

/** US telemarketing rules: 8 AM to 9 PM on the called person's clock. */
const US_EARLIEST_HOUR = 8;
const US_LATEST_HOUR = 21;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const isHour = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function isTimeZone(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
    } catch {
        return false;
    }
}

export function parseCallingWindow(value: unknown): { window: CallingWindowConfig } | { error: string } {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return { error: 'Invalid calling hours' };
    const { enabled, start_hour, end_hour, days_of_week, timezone_override } = value as Record<string, unknown>;

    if (typeof enabled !== 'boolean') return { error: 'Say whether calling hours are on or off' };
    if (!isHour(start_hour, 0, 23) || !isHour(end_hour, 1, 24)) return { error: 'Pick a start and end time' };
    if (start_hour >= end_hour) return { error: 'The end time must be after the start time' };
    if (!Array.isArray(days_of_week) || !days_of_week.every((day) => isHour(day, 0, 6))) return { error: 'Invalid calling days' };
    if (days_of_week.length === 0) return { error: 'Pick at least one day' };
    if (timezone_override !== undefined && !isTimeZone(timezone_override)) return { error: 'Invalid time zone' };

    return {
        window: {
            enabled,
            start_hour,
            end_hour,
            days_of_week: [...new Set(days_of_week as number[])].sort(),
            ...(timezone_override ? { timezone_override } : {}),
        },
    };
}

/**
 * The next time a call planned for `at` may go out, or null when `at` itself is fine.
 * The hours are read on the contact's own clock.
 */
export function nextAllowedCallTime(
    config: CallingWindowConfig | null | undefined,
    contactTimeZone: string | null | undefined,
    at: Date = new Date(),
): Date | null {
    if (!config?.enabled) return null;
    // A saved setting that could never allow a call falls back to the default hours
    const usable = 'window' in parseCallingWindow(config) ? config : DEFAULT_CALLING_WINDOW;
    const timeZone = usable.timezone_override || contactTimeZone || FALLBACK_TIME_ZONE;
    const window = { startHour: usable.start_hour, endHour: usable.end_hour, daysOfWeek: usable.days_of_week };
    return isWithinCallingWindow(timeZone, window, at) ? null : getNextValidCallTime(timeZone, window, at);
}

export function hourLabel(hour: number): string {
    if (hour === 0 || hour === 24) return '12 AM';
    if (hour === 12) return '12 PM';
    return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

function describeDays(days: number[]): string {
    const key = [...days].sort().join('');
    if (key === '0123456') return 'every day';
    if (key === '12345') return 'Monday to Friday';
    if (key === '123456') return 'Monday to Saturday';
    if (key === '06') return 'Saturday and Sunday';
    return new Intl.ListFormat('en-US', { type: 'conjunction' }).format([...days].sort().map((day) => DAY_NAMES[day]));
}

/** "9 AM to 8 PM, Monday to Friday" */
export function describeCallingWindow({ start_hour, end_hour, days_of_week }: CallingWindowConfig): string {
    return `${hourLabel(start_hour)} to ${hourLabel(end_hour)}, ${describeDays(days_of_week)}`;
}

/** Whether these hours could place a call outside what US sales-call rules generally allow. */
export function goesBeyondUsHours({ enabled, start_hour, end_hour }: CallingWindowConfig): boolean {
    return !enabled || start_hour < US_EARLIEST_HOUR || end_hour > US_LATEST_HOUR;
}
