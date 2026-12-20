import { describe, it, expect, vi, afterEach } from 'vitest';
import { zonedTimeToUtc, speakableTime, wallDateOf } from './time';
import {
    findOpenSlots, runBookingTool, validateBookingSettings, retellBookingTools, vapiBookingTools, bookingToolUrl,
    secretMatches, CHECK_TOOL, BOOK_TOOL, type BookingBackend, type LiveBookingSettings,
} from './live-booking';
import { parseToolRequest } from './parse';
import { googleBackend, calendlyBackend } from './backends';

const NY = 'America/New_York';

describe('time zone helpers', () => {
    it('converts wall-clock times in New York to UTC across DST', () => {
        expect(zonedTimeToUtc({ year: 2026, month: 12, day: 22 }, 9, 0, NY).toISOString()).toBe('2026-12-22T14:00:00.000Z');
        expect(zonedTimeToUtc({ year: 2026, month: 7, day: 1 }, 9, 0, NY).toISOString()).toBe('2026-07-01T13:00:00.000Z');
        expect(zonedTimeToUtc({ year: 2026, month: 3, day: 8 }, 9, 0, NY).toISOString()).toBe('2026-03-08T13:00:00.000Z');
    });
    it('speaks a time in the agent time zone', () => {
        expect(speakableTime(new Date('2026-12-22T15:30:00Z'), NY)).toBe('Tuesday, December 22 at 10:30 AM');
    });
});

describe('findOpenSlots', () => {
    const base = {
        tz: NY, startHour: 9, endHour: 12, weekdays: [1, 2, 3, 4, 5], durationMinutes: 30, max: 20,
        now: new Date('2026-12-21T12:00:00Z'), // Mon 7 AM NY
    };
    it('keeps to business hours on weekdays and skips busy times', () => {
        const slots = findOpenSlots({
            ...base,
            startDate: { year: 2026, month: 12, day: 21 }, days: 1,
            busy: [{ start: '2026-12-21T15:00:00Z', end: '2026-12-21T16:00:00Z' }], // 10-11 NY
        });
        expect(slots.map(s => speakableTime(s, NY).split(' at ')[1])).toEqual(['9:00 AM', '9:30 AM', '11:00 AM', '11:30 AM']);
    });
    it('skips weekends and respects the lead time', () => {
        const slots = findOpenSlots({
            ...base, now: new Date('2026-12-25T14:10:00Z'), // Fri 9:10 AM NY
            startDate: { year: 2026, month: 12, day: 25 }, days: 4, busy: [], max: 100,
        });
        const days = new Set(slots.map(s => wallDateOf(s, NY).day));
        expect([...days]).toEqual([25, 28]); // Fri then Mon
        expect(speakableTime(slots[0], NY)).toContain('10:30 AM'); // 9:10 + 60 min lead, next half hour
    });
});

function settings(over: Partial<LiveBookingSettings> = {}): LiveBookingSettings {
    return {
        enabled: true, calendar: 'google', calendar_id: 'primary', duration_minutes: 30, timezone: NY,
        start_hour: 9, end_hour: 17, weekdays: [1, 2, 3, 4, 5], days_ahead: 14, secret: 's'.repeat(48), ...over,
    };
}

function fakeBackend(over: Partial<BookingBackend> = {}): BookingBackend {
    return {
        requiresEmail: false,
        openTimes: vi.fn(async () => [new Date('2026-12-22T15:00:00Z'), new Date('2026-12-22T15:30:00Z')]),
        book: vi.fn(async () => ({ ok: true, message: 'Booked.' })),
        ...over,
    };
}

describe('runBookingTool', () => {
    const now = new Date('2026-12-21T12:00:00Z');
    it('lists open times with their start_time', async () => {
        const text = await runBookingTool(CHECK_TOOL, {}, { settings: settings(), backend: fakeBackend(), now });
        expect(text).toContain('Tuesday, December 22 at 10:00 AM (start_time: 2026-12-22T15:00:00.000Z)');
        expect(text).toContain(BOOK_TOOL);
    });
    it('looks at later days when the asked-for day is full', async () => {
        const backend = fakeBackend({ openTimes: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([new Date('2026-12-23T15:00:00Z')]) });
        const text = await runBookingTool(CHECK_TOOL, { date: '2026-12-22' }, { settings: settings(), backend, now });
        expect(text).toMatch(/^Nothing is open on Tuesday, December 22\./);
        expect(text).toContain('Wednesday, December 23');
    });
    it('refuses dates past the booking window', async () => {
        const text = await runBookingTool(CHECK_TOOL, { date: '2027-03-01' }, { settings: settings(), backend: fakeBackend(), now });
        expect(text).toContain('only open up to 14 days ahead');
    });
    it('needs a valid future start_time and a name before booking', async () => {
        const backend = fakeBackend();
        expect(await runBookingTool(BOOK_TOOL, { name: 'Ann' }, { settings: settings(), backend, now })).toContain('start_time is missing');
        expect(await runBookingTool(BOOK_TOOL, { start_time: '2026-12-01T15:00:00Z', name: 'Ann' }, { settings: settings(), backend, now })).toContain('has passed');
        expect(await runBookingTool(BOOK_TOOL, { start_time: '2026-12-22T15:00:00Z' }, { settings: settings(), backend, now })).toContain("caller's name");
        expect(backend.book).not.toHaveBeenCalled();
    });
    it('asks for an email when the calendar needs one, then books with the caller number', async () => {
        const backend = fakeBackend({ requiresEmail: true });
        const args = { start_time: '2026-12-22T15:00:00Z', name: 'Ann Lee' };
        expect(await runBookingTool(BOOK_TOOL, args, { settings: settings(), backend, now })).toContain('needs an email address');
        expect(await runBookingTool(BOOK_TOOL, { ...args, email: 'ann@' }, { settings: settings(), backend, now })).toContain('looks incomplete');
        await runBookingTool(BOOK_TOOL, { ...args, email: 'ann@example.com' }, { settings: settings(), backend, now, callerPhone: '+15555550100' });
        expect(backend.book).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ann Lee', email: 'ann@example.com', phone: '+15555550100' }));
    });
});

describe('validateBookingSettings', () => {
    it('accepts Google settings and keeps an existing secret', () => {
        const r = validateBookingSettings({ enabled: true, calendar: 'google', calendar_id: 'primary', timezone: NY }, 'keep-me');
        expect(r.settings).toMatchObject({ calendar: 'google', calendar_id: 'primary', secret: 'keep-me', weekdays: [1, 2, 3, 4, 5] });
    });
    it('makes a new secret and checks the Calendly event type', () => {
        expect(validateBookingSettings({ calendar: 'calendly', timezone: NY, event_type_uri: 'https://evil.example/x' }).error).toBe('Pick a Calendly event type');
        const r = validateBookingSettings({ calendar: 'calendly', timezone: NY, event_type_uri: 'https://api.calendly.com/event_types/ABC123' });
        expect(r.settings?.secret).toMatch(/^[0-9a-f]{48}$/);
    });
    it('rejects bad hours and time zones', () => {
        expect(validateBookingSettings({ calendar: 'google', calendar_id: 'x', timezone: 'Mars/Base' }).error).toBe('Pick a valid time zone');
        expect(validateBookingSettings({ calendar: 'google', calendar_id: 'x', timezone: NY, start_hour: 17, end_hour: 9 }).error).toMatch(/end after/);
    });
    it('compares secrets safely', () => {
        expect(secretMatches('abc', 'abc')).toBe(true);
        expect(secretMatches('abd', 'abc')).toBe(false);
        expect(secretMatches(null, 'abc')).toBe(false);
    });
});

describe('provider tool definitions', () => {
    const url = bookingToolUrl('https://app.example.com/', '11111111-1111-4111-8111-111111111111', 'sec');
    it('builds the tool URL with the key', () => {
        expect(url).toBe('https://app.example.com/api/webhooks/booking/11111111-1111-4111-8111-111111111111?key=sec');
    });
    it('makes Retell custom tools and Vapi function tools', () => {
        const r = retellBookingTools(url, true);
        expect(r.map(t => [t.type, t.name, t.url])).toEqual([['custom', CHECK_TOOL, url], ['custom', BOOK_TOOL, url]]);
        expect((r[1].parameters as { required: string[] }).required).toEqual(['start_time', 'name', 'email']);
        const v = vapiBookingTools(url, false);
        expect(v[0]).toMatchObject({ type: 'function', function: { name: CHECK_TOOL }, server: { url } });
        expect((v[1].function as { parameters: { required: string[] } }).parameters.required).toEqual(['start_time', 'name']);
    });
});

describe('parseToolRequest', () => {
    it('reads a Retell custom function call', () => {
        const p = parseToolRequest({ name: BOOK_TOOL, args: { name: 'Ann' }, call: { direction: 'inbound', from_number: '+15555550100' } });
        expect(p).toEqual({ format: 'retell', calls: [{ name: BOOK_TOOL, args: { name: 'Ann' } }], callerPhone: '+15555550100' });
    });
    it('reads Vapi tool calls, arguments as object or string', () => {
        const p = parseToolRequest({ message: {
            type: 'tool-calls',
            call: { customer: { number: '+15555550101' } },
            toolCallList: [
                { id: 'c1', function: { name: CHECK_TOOL, arguments: { date: '2026-12-22' } } },
                { id: 'c2', function: { name: BOOK_TOOL, arguments: '{"name":"Bo"}' } },
            ],
        } });
        expect(p?.format).toBe('vapi');
        expect(p?.calls).toEqual([
            { id: 'c1', name: CHECK_TOOL, args: { date: '2026-12-22' } },
            { id: 'c2', name: BOOK_TOOL, args: { name: 'Bo' } },
        ]);
        expect(p?.callerPhone).toBe('+15555550101');
    });
    it('ignores anything else', () => {
        expect(parseToolRequest({ message: { type: 'status-update' } })).toBeNull();
        expect(parseToolRequest('x')).toBeNull();
    });
});

describe('calendar backends', () => {
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

    it('Google: books only after a fresh free/busy check, at the caller\'s time', async () => {
        const calls: { url: string; body?: Record<string, unknown> }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit = {}) => {
            calls.push({ url: String(u), body: init.body ? JSON.parse(String(init.body)) : undefined });
            if (String(u).endsWith('/freeBusy')) return json({ calendars: { primary: { busy: [] } } });
            return json({ id: 'evt1', htmlLink: 'x' });
        }));
        const b = googleBackend('tok', settings(), { agentName: 'Front Desk' });
        const r = await b.book({ start: new Date('2026-12-22T15:00:00Z'), name: 'Ann Lee', email: 'ann@example.com', phone: '+15555550100' });
        expect(r.ok).toBe(true);
        expect(r.message).toContain('Tuesday, December 22 at 10:00 AM');
        const insert = calls.find(c => c.url.includes('/calendars/primary/events'))!;
        expect(insert.body).toMatchObject({
            start: { dateTime: '2026-12-22T15:00:00.000Z', timeZone: NY },
            end: { dateTime: '2026-12-22T15:30:00.000Z' },
            attendees: [{ email: 'ann@example.com' }],
        });
    });

    it('Google: says the time is taken, and never books when free/busy fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => json({ calendars: { primary: { busy: [{ start: '2026-12-22T15:00:00Z', end: '2026-12-22T16:00:00Z' }] } } })));
        const b = googleBackend('tok', settings(), { agentName: 'A' });
        expect((await b.book({ start: new Date('2026-12-22T15:00:00Z'), name: 'Ann' })).message).toContain('just taken');
        const f = vi.fn(async () => json({}, 500));
        vi.stubGlobal('fetch', f);
        const r = await b.book({ start: new Date('2026-12-22T15:00:00Z'), name: 'Ann' });
        expect(r.ok).toBe(false);
        expect(f).toHaveBeenCalledTimes(1); // no event insert
    });

    it('Calendly: reads open times in 7-day windows and books through /invitees', async () => {
        const calls: { url: URL; method: string; body?: Record<string, unknown> }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (u: string, init: RequestInit = {}) => {
            const url = new URL(String(u));
            calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined });
            if (url.pathname === '/event_type_available_times') {
                return json({ collection: [{ status: 'available', start_time: url.searchParams.get('start_time') }] });
            }
            return json({ resource: { uri: 'inv', event: 'evt' } }, 201);
        }));
        const s = settings({ calendar: 'calendly', event_type_uri: 'https://api.calendly.com/event_types/ET1' });
        const b = calendlyBackend({ apiToken: 't' }, s, { now: () => new Date('2026-12-21T12:00:00Z') });
        const times = await b.openTimes({ year: 2026, month: 12, day: 21 }, 14, 10);
        const windows = calls.filter(c => c.url.pathname === '/event_type_available_times');
        expect(windows).toHaveLength(2);
        expect(times).toHaveLength(2);
        for (const w of windows) {
            const span = Date.parse(w.url.searchParams.get('end_time')!) - Date.parse(w.url.searchParams.get('start_time')!);
            expect(span).toBeLessThanOrEqual(7 * 86400000);
        }
        const r = await b.book({ start: new Date('2026-12-22T15:00:00Z'), name: 'Ann Lee', email: 'ann@example.com', phone: '+15555550100' });
        expect(r.ok).toBe(true);
        const post = calls.find(c => c.method === 'POST')!;
        expect(post.url.pathname).toBe('/invitees');
        expect(post.body).toEqual({
            event_type: 'https://api.calendly.com/event_types/ET1',
            start_time: '2026-12-22T15:00:00.000Z',
            invitee: { name: 'Ann Lee', email: 'ann@example.com', timezone: NY, text_reminder_number: '+15555550100' },
        });
    });
});
