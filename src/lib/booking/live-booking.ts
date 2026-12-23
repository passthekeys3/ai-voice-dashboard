/**
 * Live booking: tools a voice agent calls DURING a call to find open times
 * and book one on the agency's (or client's) Google Calendar, GoHighLevel or Calendly.
 *
 * The provider (Retell custom function / Vapi function tool) POSTs to
 * /api/webhooks/booking/[agentId]?key=<secret>; this module turns the tool call
 * into a short sentence the agent can say.
 */

import crypto from 'crypto';
import {
    addDays, isValidTimeZone, parseWallDate, speakableTime, wallDateOf, weekday, zonedTimeToUtc,
    type WallDate,
} from './time';

export const CHECK_TOOL = 'check_availability';
export const BOOK_TOOL = 'book_appointment';
export const BOOKING_TOOL_NAMES = [CHECK_TOOL, BOOK_TOOL] as const;

export type BookingCalendar = 'google' | 'calendly' | 'ghl';

export const BOOKING_CALENDAR_NAMES: Record<BookingCalendar, string> = {
    google: 'Google Calendar',
    ghl: 'GoHighLevel',
    calendly: 'Calendly',
};

export interface LiveBookingSettings {
    enabled: boolean;
    calendar: BookingCalendar;
    /** Google: calendar to read and book on */
    calendar_id?: string;
    /** Calendly: event type to offer and book */
    event_type_uri?: string;
    /** GoHighLevel: calendar to offer and book */
    ghl_calendar_id?: string;
    /** Google only; the others use their own calendar's length */
    duration_minutes: number;
    timezone: string;
    /** Google only: bookable hours and days in `timezone` */
    start_hour: number;
    end_hour: number;
    weekdays: number[];
    days_ahead: number;
    /** Random per-agent key the provider sends back in the tool URL */
    secret: string;
}

export const DEFAULT_BOOKING: Omit<LiveBookingSettings, 'secret' | 'calendar' | 'timezone'> = {
    enabled: false,
    duration_minutes: 30,
    start_hour: 9,
    end_hour: 17,
    weekdays: [1, 2, 3, 4, 5],
    days_ahead: 14,
};

export function newBookingSecret(): string {
    return crypto.randomBytes(24).toString('hex');
}

/** Constant-time comparison of the key in the tool URL with the stored secret */
export function secretMatches(given: string | null, stored: string | undefined): boolean {
    if (!given || !stored) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(stored);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const int = (v: unknown, min: number, max: number): number | null => {
    const n = typeof v === 'string' ? Number(v) : v;
    return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/**
 * Validate settings sent from the agent page. Returns the cleaned settings
 * (keeping the existing secret) or an error a person can act on.
 */
export function validateBookingSettings(
    input: Record<string, unknown>,
    existingSecret?: string,
): { settings?: LiveBookingSettings; error?: string } {
    const calendar = input.calendar;
    if (calendar !== 'google' && calendar !== 'calendly' && calendar !== 'ghl') return { error: 'Pick Google Calendar, GoHighLevel or Calendly' };
    if (!isValidTimeZone(input.timezone)) return { error: 'Pick a valid time zone' };

    const duration = int(input.duration_minutes ?? DEFAULT_BOOKING.duration_minutes, 5, 240);
    const startHour = int(input.start_hour ?? DEFAULT_BOOKING.start_hour, 0, 23);
    const endHour = int(input.end_hour ?? DEFAULT_BOOKING.end_hour, 1, 24);
    const daysAhead = int(input.days_ahead ?? DEFAULT_BOOKING.days_ahead, 1, 60);
    if (duration === null) return { error: 'Meeting length must be 5 to 240 minutes' };
    if (startHour === null || endHour === null || endHour <= startHour) return { error: 'Booking hours must end after they start' };
    if (daysAhead === null) return { error: 'Booking window must be 1 to 60 days' };

    const rawDays = Array.isArray(input.weekdays) ? input.weekdays : DEFAULT_BOOKING.weekdays;
    const weekdays = [...new Set(rawDays.map(d => int(d, 0, 6)).filter((d): d is number => d !== null))].sort();
    if (weekdays.length === 0) return { error: 'Pick at least one bookable day' };

    const settings: LiveBookingSettings = {
        enabled: input.enabled === true,
        calendar,
        duration_minutes: duration,
        timezone: input.timezone,
        start_hour: startHour,
        end_hour: endHour,
        weekdays,
        days_ahead: daysAhead,
        secret: existingSecret || newBookingSecret(),
    };

    if (calendar === 'google') {
        const id = typeof input.calendar_id === 'string' ? input.calendar_id.trim() : '';
        if (!id || id.length > 300) return { error: 'Pick a Google calendar' };
        settings.calendar_id = id;
    } else if (calendar === 'ghl') {
        const id = typeof input.ghl_calendar_id === 'string' ? input.ghl_calendar_id.trim() : '';
        if (!/^[A-Za-z0-9_-]{5,64}$/.test(id)) return { error: 'Pick a GoHighLevel calendar' };
        settings.ghl_calendar_id = id;
    } else {
        const uri = typeof input.event_type_uri === 'string' ? input.event_type_uri.trim() : '';
        if (!/^https:\/\/api\.calendly\.com\/event_types\/[A-Za-z0-9-]+$/.test(uri)) return { error: 'Pick a Calendly event type' };
        settings.event_type_uri = uri;
    }
    return { settings };
}

// ─── Slot finding ──────────────────────────────────────────────────────────

export interface BusyPeriod { start: string; end: string }

/**
 * Open start times inside business hours, on bookable weekdays, in the
 * agent's time zone, that don't overlap a busy period. At least
 * `minLeadMinutes` from now, on a `stepMinutes` grid.
 */
export function findOpenSlots(params: {
    busy: BusyPeriod[];
    now: Date;
    startDate: WallDate;
    days: number;
    tz: string;
    startHour: number;
    endHour: number;
    weekdays: number[];
    durationMinutes: number;
    max: number;
    stepMinutes?: number;
    minLeadMinutes?: number;
}): Date[] {
    const step = params.stepMinutes ?? 30;
    const earliest = params.now.getTime() + (params.minLeadMinutes ?? 60) * 60000;
    const busy = params.busy.map(b => [Date.parse(b.start), Date.parse(b.end)] as const);
    const out: Date[] = [];
    for (let i = 0; i < params.days && out.length < params.max; i++) {
        const day = addDays(params.startDate, i);
        if (!params.weekdays.includes(weekday(day))) continue;
        const endOfHours = params.endHour === 24
            ? zonedTimeToUtc(addDays(day, 1), 0, 0, params.tz).getTime()
            : zonedTimeToUtc(day, params.endHour, 0, params.tz).getTime();
        for (let t = zonedTimeToUtc(day, params.startHour, 0, params.tz).getTime();
            t + params.durationMinutes * 60000 <= endOfHours && out.length < params.max;
            t += step * 60000) {
            if (t < earliest) continue;
            const end = t + params.durationMinutes * 60000;
            if (busy.some(([bs, be]) => t < be && end > bs)) continue;
            out.push(new Date(t));
        }
    }
    return out;
}

// ─── Tool handling ─────────────────────────────────────────────────────────

export interface BookingRequest {
    start: Date;
    name: string;
    email?: string;
    phone?: string;
    notes?: string;
}

/** What a calendar must offer for live booking */
export interface BookingBackend {
    /** Open start times from `startDate` for `days` days, at most `max` */
    openTimes(startDate: WallDate, days: number, max: number): Promise<Date[]>;
    /** Book; `message` is said to the caller (success) or guides the agent (failure) */
    book(req: BookingRequest): Promise<{ ok: boolean; message: string }>;
    /** Calendly needs the caller's email to book */
    requiresEmail: boolean;
}

const MAX_SLOTS_OFFERED = 6;

function str(v: unknown, max = 200): string | undefined {
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Run one tool call and return what the agent should know, as plain text */
export async function runBookingTool(
    name: string,
    args: Record<string, unknown>,
    ctx: { settings: LiveBookingSettings; backend: BookingBackend; now?: Date; callerPhone?: string },
): Promise<string> {
    const { settings, backend } = ctx;
    const now = ctx.now ?? new Date();
    const tz = settings.timezone;
    const today = wallDateOf(now, tz);
    const lastDay = addDays(today, settings.days_ahead);

    if (name === CHECK_TOOL) {
        const asked = parseWallDate(args.date);
        const start = asked && dateKey(asked) >= dateKey(today) ? asked : today;
        if (asked && dateKey(asked) > dateKey(lastDay)) {
            return `Bookings are only open up to ${settings.days_ahead} days ahead. Offer a date before ${speakableDate(lastDay, tz)}.`;
        }
        const days = asked ? 1 : settings.days_ahead;
        let slots = await backend.openTimes(start, days, MAX_SLOTS_OFFERED);
        let note = '';
        if (asked && slots.length === 0) {
            slots = await backend.openTimes(addDays(start, 1), settings.days_ahead, MAX_SLOTS_OFFERED);
            note = `Nothing is open on ${speakableDate(asked, tz)}. `;
        }
        if (slots.length === 0) {
            return `${note}No open times in the next ${settings.days_ahead} days. Offer to take a message instead.`;
        }
        const lines = slots.map(s => `- ${speakableTime(s, tz)} (start_time: ${s.toISOString()})`);
        return `${note}Open times (${tz}):\n${lines.join('\n')}\n`
            + 'Offer two or three of these. When the caller picks one, confirm it back, then call '
            + `${BOOK_TOOL} with that start_time${backend.requiresEmail ? ', their name and their email address' : ' and their name'}.`;
    }

    if (name === BOOK_TOOL) {
        const startRaw = str(args.start_time, 40);
        const start = startRaw ? new Date(startRaw) : null;
        if (!start || Number.isNaN(start.getTime())) {
            return `start_time is missing or not a valid time. Call ${CHECK_TOOL} and use one of the start_time values it returns.`;
        }
        if (start.getTime() < now.getTime()) {
            return `That time has passed. Call ${CHECK_TOOL} for current open times.`;
        }
        const callerName = str(args.name, 100);
        if (!callerName) return "Ask for the caller's name, then call book_appointment again.";
        const email = str(args.email, 200);
        if (email && !EMAIL_RE.test(email)) return 'That email address looks incomplete. Ask the caller to spell it, then try again.';
        if (backend.requiresEmail && !email) {
            return 'This calendar needs an email address to book. Ask the caller for it, spell it back to confirm, then call book_appointment again.';
        }
        const result = await backend.book({
            start,
            name: callerName,
            email,
            phone: str(args.phone, 30) || ctx.callerPhone,
            notes: str(args.notes, 500),
        });
        return result.message;
    }

    return `Unknown tool ${name}.`;
}

function dateKey(d: WallDate): string {
    return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

function speakableDate(d: WallDate, tz: string): string {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric' })
        .format(zonedTimeToUtc(d, 12, 0, tz));
}

// ─── Tool definitions for the voice providers ──────────────────────────────

const CHECK_DESCRIPTION =
    'Find open appointment times on the business calendar. Use it before offering any time. '
    + 'Pass date (YYYY-MM-DD) when the caller asks for a specific day; leave it out to get the next open times.';
const BOOK_DESCRIPTION =
    'Book an appointment at a time returned by check_availability, after the caller has confirmed it. '
    + 'Never invent a start_time.';

const CHECK_PARAMS = {
    type: 'object',
    properties: {
        date: { type: 'string', description: 'Day the caller wants, as YYYY-MM-DD. Optional.' },
    },
};

function bookParams(requiresEmail: boolean) {
    return {
        type: 'object',
        properties: {
            start_time: { type: 'string', description: 'The start_time value from check_availability, unchanged.' },
            name: { type: 'string', description: "Caller's full name." },
            email: { type: 'string', description: requiresEmail ? "Caller's email address (required)." : "Caller's email address, if they gave one." },
            phone: { type: 'string', description: "Caller's phone number, if different from the number they called from." },
            notes: { type: 'string', description: 'What the appointment is about, in a few words.' },
        },
        required: requiresEmail ? ['start_time', 'name', 'email'] : ['start_time', 'name'],
    };
}

/** URL the provider calls; the per-agent secret authenticates it */
export function bookingToolUrl(appUrl: string, agentId: string, secret: string): string {
    return `${appUrl.replace(/\/$/, '')}/api/webhooks/booking/${encodeURIComponent(agentId)}?key=${encodeURIComponent(secret)}`;
}

/** Retell general_tools entries (type "custom") */
export function retellBookingTools(url: string, requiresEmail: boolean): Record<string, unknown>[] {
    const common = { type: 'custom', url, method: 'POST', speak_during_execution: true, timeout_ms: 15000 };
    return [
        {
            ...common, name: CHECK_TOOL, description: CHECK_DESCRIPTION, parameters: CHECK_PARAMS,
            execution_message_description: 'Let me check the calendar.', execution_message_type: 'static_text',
        },
        {
            ...common, name: BOOK_TOOL, description: BOOK_DESCRIPTION, parameters: bookParams(requiresEmail),
            execution_message_description: "One moment while I book that.", execution_message_type: 'static_text',
        },
    ];
}

/** Vapi inline function tools (model.tools) */
export function vapiBookingTools(url: string, requiresEmail: boolean): Record<string, unknown>[] {
    return [
        {
            type: 'function',
            function: { name: CHECK_TOOL, description: CHECK_DESCRIPTION, parameters: CHECK_PARAMS },
            server: { url },
            messages: [{ type: 'request-start', content: 'Let me check the calendar.' }],
        },
        {
            type: 'function',
            function: { name: BOOK_TOOL, description: BOOK_DESCRIPTION, parameters: bookParams(requiresEmail) },
            server: { url },
            messages: [{ type: 'request-start', content: 'One moment while I book that.' }],
        },
    ];
}

/** Drop our booking tools from a tool list, keeping everything else */
export function withoutBookingTools<T>(tools: T[] | undefined, nameOf: (t: T) => string | undefined): T[] {
    return (tools || []).filter(t => !BOOKING_TOOL_NAMES.includes(nameOf(t) as typeof BOOKING_TOOL_NAMES[number]));
}
