/**
 * Timezone Detection & Calling Window Enforcement
 *
 * Detects lead timezone from phone number area codes (NANP) or country codes,
 * enforces configurable calling windows with DST-correct time handling.
 *
 * Uses Node.js built-in Intl.DateTimeFormat for timezone conversion (handles DST natively).
 */

import { AREA_CODE_TIMEZONES } from './area-codes';
import { COUNTRY_CODE_TIMEZONES } from './country-codes';

export interface CallingWindow {
  startHour: number;      // 0-23, e.g. 9
  endHour: number;        // 1-24, e.g. 20 (calls stop at 8 PM)
  daysOfWeek?: number[];  // 0=Sun, 1=Mon...6=Sat. Default: [1,2,3,4,5] (weekdays)
}

/**
 * Detect the IANA timezone for a phone number.
 *
 * For NANP numbers (+1): uses area code for precise US/Canada/Caribbean mapping.
 * For international numbers: uses country calling code for capital-city timezone.
 *
 * @param phoneNumber - E.164 format phone number (e.g., +14155551234)
 * @returns IANA timezone string or null if unrecognized
 */
export function detectTimezone(phoneNumber: string): string | null {
  // Strip all non-digit characters except leading +
  const cleaned = phoneNumber.replace(/[^\d+]/g, '');

  // Ensure we have a + prefix or at least digits
  const digits = cleaned.startsWith('+') ? cleaned.slice(1) : cleaned;

  if (!digits || digits.length < 4) {
    return null;
  }

  // NANP numbers: country code 1 + 3-digit area code
  if (digits.startsWith('1') && digits.length >= 4) {
    const areaCode = digits.slice(1, 4);
    const tz = AREA_CODE_TIMEZONES[areaCode];
    if (tz) return tz;
  }

  // International: try matching country codes (longest first: 3, 2, 1 digit)
  for (const len of [3, 2, 1]) {
    const countryCode = digits.slice(0, len);
    const tz = COUNTRY_CODE_TIMEZONES[countryCode];
    if (tz) return tz;
  }

  return null;
}

/**
 * Extract the hour (0-23) in a given timezone for a reference date.
 * Defaults to the current time if no reference date is provided.
 */
export function getLocalHour(timezone: string, referenceDate: Date = new Date()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    hour12: false,
  });
  const hour = parseInt(formatter.format(referenceDate), 10);
  return hour === 24 ? 0 : hour; // Intl may format midnight as 24
}

/**
 * Extract the day of week (0=Sun, 6=Sat) in a given timezone for a reference date.
 * Defaults to the current time if no reference date is provided.
 */
export function getLocalDay(timezone: string, referenceDate: Date = new Date()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
  });
  const day = formatter.format(referenceDate);
  const dayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  return dayMap[day] ?? 0;
}

/**
 * Check if a given time in the given timezone is within the calling window.
 *
 * @param timezone - IANA timezone string
 * @param window - Calling window configuration
 * @param referenceDate - The date/time to check (defaults to now)
 * @returns true if calls are allowed at the reference time in the lead's timezone
 */
export function isWithinCallingWindow(
  timezone: string,
  window: CallingWindow,
  referenceDate: Date = new Date(),
): boolean {
  const hour = getLocalHour(timezone, referenceDate);
  const day = getLocalDay(timezone, referenceDate);
  const allowedDays = window.daysOfWeek ?? [1, 2, 3, 4, 5];

  // Check day of week
  if (!allowedDays.includes(day)) {
    return false;
  }

  // Check hour range (handles same-day ranges only, e.g. 9-20)
  if (window.startHour <= window.endHour) {
    return hour >= window.startHour && hour < window.endHour;
  }

  // Handle overnight ranges (e.g. 22-6) - unlikely but supported
  return hour >= window.startHour || hour < window.endHour;
}

/**
 * The next moment the calling window opens in the lead's timezone, at or after `from`.
 * Returns `from` itself when it is already inside the window.
 */
export function getNextValidCallTime(
  timezone: string,
  window: CallingWindow,
  from: Date = new Date(),
): Date {
  if (isWithinCallingWindow(timezone, window, from)) return from;

  const allowedDays = window.daysOfWeek ?? [1, 2, 3, 4, 5];
  const local = new Date(from.getTime() + getUtcOffset(timezone, from));

  for (let daysAhead = 0; daysAhead <= 7; daysAhead++) {
    // A local calendar day, held as if it were UTC so the server's own timezone never matters
    const opensLocal = new Date(Date.UTC(
      local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysAhead, window.startHour,
    ));
    if (!allowedDays.includes(opensLocal.getUTCDay())) continue;
    const opens = localToUtc(timezone, opensLocal);
    if (opens > from) return opens;
  }

  // No day is allowed: look again tomorrow
  return new Date(from.getTime() + 24 * 60 * 60 * 1000);
}

/** How far a timezone's clock is ahead of UTC at a given moment, in milliseconds. */
function getUtcOffset(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return local - Math.floor(at.getTime() / 1000) * 1000;
}

/** Turn a local time (held in UTC fields) into the real moment. The second pass settles clock changes. */
function localToUtc(timezone: string, local: Date): Date {
  const guess = new Date(local.getTime() - getUtcOffset(timezone, local));
  return new Date(local.getTime() - getUtcOffset(timezone, guess));
}

/**
 * Format a timezone for display.
 *
 * @param timezone - IANA timezone string
 * @returns Formatted string like "EST (UTC-5)" or "PDT (UTC-7)"
 */
export function formatTimezoneDisplay(timezone: string): string {
  const now = new Date();
  const abbr = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'short',
  }).formatToParts(now).find(p => p.type === 'timeZoneName')?.value ?? timezone;

  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'longOffset',
  }).formatToParts(now).find(p => p.type === 'timeZoneName')?.value ?? '';

  return `${abbr} (${offset})`;
}

/**
 * Format the current local time in a timezone for display.
 *
 * @param timezone - IANA timezone string
 * @returns Formatted string like "2:30 PM"
 */
export function formatLocalTime(timezone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());
}
