import { describe, it, expect } from 'vitest';
import {
    parseCsv,
    parseContactsCsv,
    cleanContacts,
    lastCallTime,
    planCallTimes,
    campaignDisplayStatus,
    emptyCounts,
    toVariableKey,
    MAX_CAMPAIGN_CONTACTS,
} from './contacts';
import { nextAllowedCallTime } from '@/lib/timezone/calling-window';

describe('parseCsv', () => {
    it('handles quotes, escaped quotes, CRLF and a BOM', () => {
        const rows = parseCsv('\uFEFFphone,note\r\n"+1 415 555 0100","said ""hi"", then left"\r\n');
        expect(rows).toEqual([['phone', 'note'], ['+1 415 555 0100', 'said "hi", then left']]);
    });

    it('drops blank lines', () => {
        expect(parseCsv('a\n\n\nb\n')).toEqual([['a'], ['b']]);
    });
});

describe('parseContactsCsv', () => {
    it('reads phone, first/last name and keeps other columns as variables', () => {
        const out = parseContactsCsv('Phone Number,First Name,Last Name,Appointment Date\n(415) 555-0100,Ana,Lopez,March 3\n');
        expect(out.headerError).toBeUndefined();
        expect(out.contacts).toEqual([
            {
                phone: '+14155550100',
                name: 'Ana Lopez',
                variables: { first_name: 'Ana', last_name: 'Lopez', appointment_date: 'March 3' },
            },
        ]);
    });

    it('reports a missing phone column', () => {
        expect(parseContactsCsv('name,email\nAna,a@x.com').headerError).toMatch(/phone/);
    });

    it('skips invalid numbers and duplicates with row numbers', () => {
        const out = parseContactsCsv('phone,name\n4155550100,A\nabc,B\n+14155550100,C\n\n');
        expect(out.contacts).toHaveLength(1);
        expect(out.duplicates).toBe(1);
        expect(out.issues).toEqual([{ row: 3, reason: 'Invalid phone number "abc"' }]);
    });
});

describe('cleanContacts', () => {
    it('caps at the contact limit and counts the rest as truncated', () => {
        const input = Array.from({ length: MAX_CAMPAIGN_CONTACTS + 5 }, (_, i) => ({
            phone: `+1415${String(5000000 + i).padStart(7, '0')}`,
        }));
        const out = cleanContacts(input);
        expect(out.contacts).toHaveLength(MAX_CAMPAIGN_CONTACTS);
        expect(out.truncated).toBe(5);
    });

    it('sanitizes variable keys and drops non-object variables', () => {
        const out = cleanContacts([
            { phone: '+14155550100', variables: { 'Pet Name!': 'Rex', empty: '  ' } },
            { phone: '+14155550101', variables: ['x'] },
        ]);
        expect(out.contacts[0].variables).toEqual({ pet_name: 'Rex' });
        expect(out.contacts[1].variables).toBeUndefined();
    });

    it('rejects a non-string phone', () => {
        expect(cleanContacts([{ phone: 4155550100 }]).issues[0].reason).toBe('Missing phone number');
    });
});

describe('toVariableKey', () => {
    it('makes lower snake case', () => {
        expect(toVariableKey('  Appointment-Date (local) ')).toBe('appointment_date_local');
    });
});

describe('planCallTimes', () => {
    it('spaces batches 5 minutes apart', () => {
        const start = new Date('2026-12-20T15:00:00Z');
        const times = planCallTimes(Array(5).fill(null), start, 2).map((d) => d.toISOString());
        expect(times).toEqual([
            '2026-12-20T15:00:00.000Z',
            '2026-12-20T15:00:00.000Z',
            '2026-12-20T15:05:00.000Z',
            '2026-12-20T15:05:00.000Z',
            '2026-12-20T15:10:00.000Z',
        ]);
    });

    it('clamps an out-of-range batch size', () => {
        const start = new Date('2026-12-20T15:00:00Z');
        expect(planCallTimes(Array(2).fill(null), start, 0)[1].getTime() - start.getTime()).toBe(5 * 60_000);
        expect(planCallTimes(Array(60).fill(null), start, 500)[59].getTime() - start.getTime()).toBe(5 * 60_000);
    });

    describe('with calling hours', () => {
        const hours = { enabled: true, start_hour: 9, end_hour: 20, days_of_week: [1, 2, 3, 4, 5] };
        const NEW_YORK = 'America/New_York';
        const LOS_ANGELES = 'America/Los_Angeles';
        const iso = (times: Date[]) => times.map((t) => t.toISOString().slice(0, 16));

        it('keeps the pace after waiting for the morning', () => {
            // Monday 7:55 PM in New York: one batch fits, the rest continue at 9 AM, two at a time
            const start = new Date('2026-12-22T00:55:00Z');
            expect(iso(planCallTimes(Array(6).fill(NEW_YORK), start, 2, hours))).toEqual([
                '2026-12-22T00:55', '2026-12-22T00:55',
                '2026-12-22T14:00', '2026-12-22T14:00',
                '2026-12-22T14:05', '2026-12-22T14:05',
            ]);
        });

        it('calls people who are awake while others wait, sharing the pace', () => {
            // Monday 9 AM in New York, 6 AM in Los Angeles
            const start = new Date('2026-12-21T14:00:00Z');
            const times = planCallTimes([LOS_ANGELES, NEW_YORK, LOS_ANGELES, NEW_YORK], start, 1, hours);
            expect(iso(times)).toEqual(['2026-12-21T17:00', '2026-12-21T14:00', '2026-12-21T17:05', '2026-12-21T14:05']);
            expect(lastCallTime(times)?.toISOString()).toBe('2026-12-21T17:05:00.000Z');
        });

        it('never goes over the pace or outside the hours on a big mixed list', () => {
            const zones = [NEW_YORK, LOS_ANGELES, null, 'Europe/London', 'Asia/Tokyo'];
            const list = Array.from({ length: 1000 }, (_, i) => zones[i % zones.length]);
            const times = planCallTimes(list, new Date('2026-12-24T22:03:00Z'), 3, hours);
            const perTime = new Map<number, number>();
            times.forEach((time, i) => {
                perTime.set(time.getTime(), (perTime.get(time.getTime()) ?? 0) + 1);
                expect(nextAllowedCallTime(hours, list[i], time)).toBeNull();
            });
            expect(Math.max(...perTime.values())).toBeLessThanOrEqual(3);
        });
    });
});

describe('campaignDisplayStatus', () => {
    const now = new Date('2026-12-20T15:00:00Z');
    it('derives completed when nothing is open', () => {
        expect(campaignDisplayStatus('active', { ...emptyCounts(), completed: 3 }, '2026-12-20T14:00:00Z', now)).toBe('completed');
    });
    it('shows scheduled before the start time', () => {
        expect(campaignDisplayStatus('active', { ...emptyCounts(), pending: 3 }, '2026-12-21T14:00:00Z', now)).toBe('scheduled');
    });
    it('passes through paused and cancelled', () => {
        expect(campaignDisplayStatus('paused', { ...emptyCounts(), paused: 3 }, '2026-12-20T14:00:00Z', now)).toBe('paused');
        expect(campaignDisplayStatus('cancelled', emptyCounts(), '2026-12-20T14:00:00Z', now)).toBe('cancelled');
    });
    it('is running once calls are underway', () => {
        expect(campaignDisplayStatus('active', { ...emptyCounts(), pending: 1, completed: 1 }, '2026-12-20T14:00:00Z', now)).toBe('running');
    });
});
