import { describe, it, expect } from 'vitest';
import {
    parseCsv,
    parseContactsCsv,
    cleanContacts,
    planCallTimes,
    campaignDisplayStatus,
    emptyCounts,
    toVariableKey,
    MAX_CAMPAIGN_CONTACTS,
} from './contacts';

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
        const times = planCallTimes(5, start, 2).map((d) => d.toISOString());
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
        expect(planCallTimes(2, start, 0)[1].getTime() - start.getTime()).toBe(5 * 60_000);
        expect(planCallTimes(60, start, 500)[59].getTime() - start.getTime()).toBe(5 * 60_000);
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
