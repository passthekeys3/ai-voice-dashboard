import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ghlBackend } from './backends';
import { runBookingTool, validateBookingSettings, type LiveBookingSettings } from './live-booking';
import { bookNextAvailableAppointment, getCalendarFreeSlots, searchContactByPhone } from '@/lib/integrations/ghl';

const NY = 'America/New_York';
const NOW = new Date('2027-01-04T13:00:00Z'); // Mon 8 AM in New York
const config = { apiKey: 'tok', locationId: 'loc1' };
const settings: LiveBookingSettings = {
    enabled: true, calendar: 'ghl', ghl_calendar_id: 'cal12345', duration_minutes: 30, timezone: NY,
    start_hour: 9, end_hour: 17, weekdays: [1, 2, 3, 4, 5], days_ahead: 14, secret: 's'.repeat(48),
};

/** A tiny GoHighLevel that answers in the shapes its API reference documents */
interface Sent { method: string; path: string; query: URLSearchParams; headers: Record<string, string>; body?: Record<string, unknown> }
let sent: Sent[];
let ghl: {
    slots: Record<string, unknown>;
    contacts: { id: string; phone?: string; firstName?: string }[];
    calendar: Record<string, unknown>;
    fail: Partial<Record<string, number>>;
    onCreate?: () => void;
};

const find = (method: string, path: string) => sent.filter(r => r.method === method && r.path === path);

beforeEach(() => {
    sent = [];
    ghl = {
        slots: {
            '2027-01-05': { slots: ['2027-01-05T14:00:00-05:00', '2027-01-05T10:00:00-05:00'] },
            '2027-01-04': { slots: ['2027-01-04T15:00:00-05:00'] },
            traceId: 'abc-123',
        },
        contacts: [],
        calendar: { id: 'cal12345', name: 'Visits', slotDuration: 1, slotDurationUnit: 'hours' },
        fail: {},
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
        const url = new URL(input);
        const req: Sent = {
            method: init.method || 'GET', path: url.pathname, query: url.searchParams,
            headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined,
        };
        sent.push(req);
        const key = `${req.method} ${req.path}`;
        if (ghl.fail[key]) {
            ghl.onCreate?.();
            return new Response('{}', { status: ghl.fail[key] });
        }
        const reply = {
            'GET /calendars/cal12345/free-slots': ghl.slots,
            'GET /calendars/cal12345': { calendar: ghl.calendar },
            'GET /contacts/': { contacts: ghl.contacts },
            'POST /contacts/upsert': { new: true, contact: { id: 'new-contact' } },
            'POST /contacts/': { contact: { id: 'new-contact' } },
            'POST /calendars/events/appointments': { id: 'appt1' },
        }[key];
        return reply ? Response.json(reply) : new Response('{}', { status: 404 });
    }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const backend = () => ghlBackend(config, settings, { agentName: 'Front Desk', now: () => NOW });
const run = (name: string, args: Record<string, unknown>, callerPhone?: string) =>
    runBookingTool(name, args, { settings, backend: backend(), now: NOW, callerPhone });

describe('GoHighLevel open times', () => {
    it('reads the documented reply, in order, ignoring the trace ID', async () => {
        const slots = await getCalendarFreeSlots(config, 'cal12345', NOW, new Date('2027-01-06T05:00:00Z'), NY);
        expect(slots?.map(s => s.toISOString())).toEqual(['2027-01-04T20:00:00.000Z', '2027-01-05T15:00:00.000Z', '2027-01-05T19:00:00.000Z']);
        expect(sent[0].headers.Version).toBe('2021-04-15');
    });

    it('splits a range longer than the 31 days GoHighLevel allows', async () => {
        await getCalendarFreeSlots(config, 'cal12345', NOW, new Date(NOW.getTime() + 60 * 86_400_000));
        expect(sent).toHaveLength(2);
        for (const r of sent) expect(Number(r.query.get('endDate')) - Number(r.query.get('startDate'))).toBeLessThanOrEqual(31 * 86_400_000);
        expect(sent[1].query.get('startDate')).toBe(sent[0].query.get('endDate'));
    });

    it('tells the agent the open times', async () => {
        const text = await run('check_availability', {});
        expect(text).toContain('Monday, January 4 at 3:00 PM (start_time: 2027-01-04T20:00:00.000Z)');
        expect(text.indexOf('January 4')).toBeLessThan(text.indexOf('January 5'));
    });

    it('fails loudly when GoHighLevel is down, instead of saying nothing is open', async () => {
        ghl.fail['GET /calendars/cal12345/free-slots'] = 500;
        await expect(run('check_availability', {})).rejects.toThrow('GoHighLevel');
    });
});

describe('booking on GoHighLevel during a call', () => {
    const args = { start_time: '2027-01-05T15:00:00.000Z', name: 'Ana Maria Lopez', notes: 'Leaky tap' };

    it('books for a new caller, using the calendar’s own length', async () => {
        expect(await run('book_appointment', args, '+14155550123')).toContain('Booked for Tuesday, January 5 at 10:00 AM');
        expect(find('POST', '/contacts/upsert')[0].body).toMatchObject({ locationId: 'loc1', firstName: 'Ana', lastName: 'Maria Lopez', phone: '+14155550123' });
        expect(find('POST', '/contacts/upsert')[0].body).not.toHaveProperty('tags');
        expect(find('POST', '/calendars/events/appointments')[0].body).toMatchObject({
            calendarId: 'cal12345', locationId: 'loc1', contactId: 'new-contact', appointmentStatus: 'confirmed',
            startTime: '2027-01-05T15:00:00.000Z', endTime: '2027-01-05T16:00:00.000Z', title: 'Ana Maria Lopez - Leaky tap',
        });
    });

    it('uses the caller’s existing contact without changing it', async () => {
        ghl.contacts = [{ id: 'someone-else', phone: '+14155559999' }, { id: 'known', phone: '(415) 555-0123' }];
        await run('book_appointment', args, '+14155550123');
        expect(find('POST', '/contacts/upsert')).toHaveLength(0);
        expect(find('POST', '/calendars/events/appointments')[0].body).toMatchObject({ contactId: 'known' });
    });

    it('will not book a time that is not open', async () => {
        expect(await run('book_appointment', { ...args, start_time: '2027-01-05T16:00:00.000Z' }, '+14155550123')).toContain('just taken');
        expect(sent.some(r => r.method === 'POST')).toBe(false);
    });

    it('asks for a number when there is none, such as on a website call', async () => {
        expect(await run('book_appointment', args)).toContain('phone number');
        expect(sent).toHaveLength(0);
        expect(await run('book_appointment', { ...args, phone: '415 555 0123' })).toContain('Booked for');
    });

    it('offers other times if someone takes the slot first, and a message if GoHighLevel fails', async () => {
        ghl.fail['POST /calendars/events/appointments'] = 400;
        expect(await run('book_appointment', args, '+14155550123')).toContain("couldn't book");
        ghl.onCreate = () => { ghl.slots = {}; };
        expect(await run('book_appointment', args, '+14155550123')).toContain('just taken');
    });
});

describe('booking after the call (workflow action)', () => {
    it('takes the first open time and the calendar’s length', async () => {
        const res = await bookNextAvailableAppointment(config, { phoneNumber: '+14155550123', calendarId: 'cal12345', notes: 'Follow up' });
        expect(res).toMatchObject({ success: true, appointmentId: 'appt1', startTime: '2027-01-04T20:00:00.000Z' });
        expect(find('POST', '/calendars/events/appointments')[0].body).toMatchObject({ endTime: '2027-01-04T21:00:00.000Z', description: 'Follow up' });
    });
});

describe('GoHighLevel settings and contact search', () => {
    it('needs a calendar', () => {
        const base = { calendar: 'ghl', timezone: NY };
        expect(validateBookingSettings(base).error).toBe('Pick a GoHighLevel calendar');
        expect(validateBookingSettings({ ...base, ghl_calendar_id: '../contacts' }).error).toBe('Pick a GoHighLevel calendar');
        expect(validateBookingSettings({ ...base, ghl_calendar_id: 'cal12345' }).settings).toMatchObject({ calendar: 'ghl', ghl_calendar_id: 'cal12345' });
    });

    it('ignores search results with a different number', async () => {
        ghl.contacts = [{ id: 'x', phone: '+14155559999' }, { id: 'y' }];
        expect(await searchContactByPhone(config, '+14155550123')).toBeNull();
    });
});
