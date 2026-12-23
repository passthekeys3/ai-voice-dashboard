import { describe, expect, it } from 'vitest';
import type { CallingWindowConfig } from '@/types/database';
import { describeCallingWindow, goesBeyondUsHours, nextAllowedCallTime, parseCallingWindow } from './calling-window';

const weekdays: CallingWindowConfig = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };
const next = (config: CallingWindowConfig, zone: string | null, at: string) =>
    nextAllowedCallTime(config, zone, new Date(at))?.toISOString() ?? null;

describe('nextAllowedCallTime', () => {
    it('allows any time while calling hours are off or were never set', () => {
        expect(next({ ...weekdays, enabled: false }, 'America/New_York', '2026-12-20T08:00:00Z')).toBeNull();
        expect(nextAllowedCallTime(null, 'America/New_York')).toBeNull();
    });

    it.each([
        // New York is UTC-5 in December. Dec 21 2026 is a Monday.
        ['one minute before opening', 'America/New_York', '2026-12-21T13:59:00Z', '2026-12-21T14:00:00.000Z'],
        ['at opening', 'America/New_York', '2026-12-21T14:00:00Z', null],
        ['the last minute', 'America/New_York', '2026-12-22T00:59:00Z', null],
        ['at closing', 'America/New_York', '2026-12-22T01:00:00Z', '2026-12-22T14:00:00.000Z'],
        ['Friday evening waits for Monday', 'America/New_York', '2026-12-26T01:30:00Z', '2026-12-28T14:00:00.000Z'],
        ['Saturday waits for Monday', 'America/New_York', '2026-12-26T16:00:00Z', '2026-12-28T14:00:00.000Z'],
        ['open in New York but not in Los Angeles', 'America/Los_Angeles', '2026-12-21T15:00:00Z', '2026-12-21T17:00:00.000Z'],
        ['across the date line', 'Pacific/Auckland', '2026-12-21T17:00:00Z', '2026-12-21T20:00:00.000Z'],
        ['a half-hour zone', 'Asia/Kolkata', '2026-12-21T01:00:00Z', '2026-12-21T03:30:00.000Z'],
        ['a zone behind UTC, late', 'Pacific/Honolulu', '2026-12-22T07:00:00Z', '2026-12-22T19:00:00.000Z'],
        ['over the clocks going forward', 'America/New_York', '2026-03-07T15:00:00Z', '2026-03-09T13:00:00.000Z'],
        ['over the clocks going back', 'America/New_York', '2026-10-31T15:00:00Z', '2026-11-02T14:00:00.000Z'],
        ['no known zone uses US Eastern', null, '2026-12-21T13:00:00Z', '2026-12-21T14:00:00.000Z'],
    ])('%s', (_name, zone, at, expected) => {
        expect(next(weekdays, zone, at)).toBe(expected);
    });

    it('starts from the planned time, not from now', () => {
        // Saturday Jan 16 2027 moves to that Monday, not to the next opening after today
        expect(next(weekdays, 'America/New_York', '2027-01-16T16:00:00Z')).toBe('2027-01-18T14:00:00.000Z');
    });

    it('always lands inside the hours', () => {
        for (const zone of ['America/New_York', 'America/Phoenix', 'Europe/London', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
            for (let hour = 0; hour < 24 * 8; hour += 5) {
                const at = new Date(Date.UTC(2026, 9, 28, hour, 17));
                const moved = nextAllowedCallTime(weekdays, zone, at);
                if (!moved) continue;
                expect(moved.getTime()).toBeGreaterThan(at.getTime());
                expect(nextAllowedCallTime(weekdays, zone, moved)).toBeNull();
                expect(moved.getTime() - at.getTime()).toBeLessThan(4 * 24 * 3_600_000);
            }
        }
    });

    it('can run until midnight', () => {
        const late = { ...weekdays, end_hour: 24 };
        expect(next(late, 'America/New_York', '2026-12-22T04:59:00Z')).toBeNull();
        expect(next(late, 'America/New_York', '2026-12-22T05:00:00Z')).toBe('2026-12-22T14:00:00.000Z');
    });

    it('uses the default hours when the saved ones could never allow a call', () => {
        expect(next({ ...weekdays, days_of_week: [] }, 'America/New_York', '2026-12-21T13:00:00Z')).toBe('2026-12-21T14:00:00.000Z');
    });
});

describe('parseCallingWindow', () => {
    it('keeps only the known fields and tidies the days', () => {
        expect(parseCallingWindow({ ...weekdays, days_of_week: [5, 1, 1], extra: 'x' })).toEqual({
            window: { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 5] },
        });
    });

    it('keeps a saved time zone', () => {
        expect(parseCallingWindow({ ...weekdays, timezone_override: 'Europe/London' })).toEqual({ window: { ...weekdays, timezone_override: 'Europe/London' } });
    });

    it.each([
        ['nothing', null],
        ['a list', []],
        ['no on/off', { ...weekdays, enabled: undefined }],
        ['an end before the start', { ...weekdays, start_hour: 20, end_hour: 9 }],
        ['no hours at all', { ...weekdays, start_hour: 9, end_hour: 9 }],
        ['a half hour', { ...weekdays, start_hour: 9.5 }],
        ['hour 25', { ...weekdays, end_hour: 25 }],
        ['no days', { ...weekdays, days_of_week: [] }],
        ['day 7', { ...weekdays, days_of_week: [7] }],
        ['a made-up time zone', { ...weekdays, timezone_override: 'Mars/Base' }],
    ])('refuses %s', (_name, value) => {
        expect(parseCallingWindow(value)).toHaveProperty('error');
    });
});

describe('wording', () => {
    it.each([
        [weekdays, '9 AM to 8 PM, Monday to Friday'],
        [{ ...weekdays, days_of_week: [0, 1, 2, 3, 4, 5, 6], end_hour: 24 }, '9 AM to 12 AM, every day'],
        [{ ...weekdays, days_of_week: [1, 3], start_hour: 12 }, '12 PM to 8 PM, Monday and Wednesday'],
    ])('describes the hours', (config, text) => {
        expect(describeCallingWindow(config)).toBe(text);
    });

    it('warns only outside 8 AM to 9 PM, or when off', () => {
        expect(goesBeyondUsHours({ ...weekdays, start_hour: 8, end_hour: 21 })).toBe(false);
        expect(goesBeyondUsHours({ ...weekdays, start_hour: 7 })).toBe(true);
        expect(goesBeyondUsHours({ ...weekdays, end_hour: 22 })).toBe(true);
        expect(goesBeyondUsHours({ ...weekdays, enabled: false })).toBe(true);
    });
});
