/**
 * Calendar backends for live booking: Google Calendar (free/busy + insert)
 * and Calendly (Scheduling API: available times + POST /invitees).
 */

import { getFreeBusy, createEvent } from '@/lib/integrations/gcal';
import { getEventTypeAvailableTimes, createInvitee, type CalendlyConfig } from '@/lib/integrations/calendly';
import { addDays, speakableTime, zonedTimeToUtc, type WallDate } from './time';
import { findOpenSlots, type BookingBackend, type LiveBookingSettings } from './live-booking';

const TAKEN = 'That time was just taken. Call check_availability again and offer the caller other times.';
const FAILED = "I couldn't book that time because the calendar didn't respond. Apologise, and offer to take a message so someone can call back.";

export function googleBackend(
    accessToken: string,
    settings: LiveBookingSettings,
    meta: { agentName: string; now?: () => Date },
): BookingBackend {
    const calendarId = settings.calendar_id!;
    const tz = settings.timezone;
    const now = meta.now ?? (() => new Date());

    async function busyBetween(start: Date, end: Date) {
        const res = await getFreeBusy({ accessToken }, {
            calendarIds: [calendarId], timeMin: start.toISOString(), timeMax: end.toISOString(), timeZone: tz,
        });
        // getFreeBusy answers {} on any error, so a missing key means we don't know
        return calendarId in res ? res[calendarId] : null;
    }

    return {
        requiresEmail: false,
        async openTimes(startDate: WallDate, days: number, max: number) {
            const from = zonedTimeToUtc(startDate, 0, 0, tz);
            const to = zonedTimeToUtc(addDays(startDate, days), 0, 0, tz);
            const busy = await busyBetween(from, to);
            if (!busy) throw new Error('Google Calendar free/busy failed');
            return findOpenSlots({
                busy, now: now(), startDate, days, tz,
                startHour: settings.start_hour, endHour: settings.end_hour, weekdays: settings.weekdays,
                durationMinutes: settings.duration_minutes, max,
            });
        },
        async book(req) {
            const end = new Date(req.start.getTime() + settings.duration_minutes * 60000);
            const busy = await busyBetween(req.start, end);
            if (!busy) return { ok: false, message: FAILED };
            if (busy.length > 0) return { ok: false, message: TAKEN };
            const details = [
                `Booked by ${meta.agentName} during a phone call.`,
                `Caller: ${req.name}`,
                req.phone ? `Phone: ${req.phone}` : null,
                req.email ? `Email: ${req.email}` : null,
                req.notes ? `Notes: ${req.notes}` : null,
            ].filter(Boolean).join('\n');
            const created = await createEvent({ accessToken }, {
                calendarId,
                summary: `${req.name}${req.notes ? ` - ${req.notes.slice(0, 60)}` : ''}`,
                description: details,
                startTime: req.start.toISOString(),
                endTime: end.toISOString(),
                timeZone: tz,
                attendees: req.email ? [req.email] : undefined,
            });
            if (!created.success) return { ok: false, message: FAILED };
            return {
                ok: true,
                message: `Booked for ${speakableTime(req.start, tz)}. Confirm the day and time with the caller`
                    + (req.email ? ' and tell them an invitation is going to their email.' : '.'),
            };
        },
    };
}

/** Calendly only answers up to 7 days per availability request */
const CALENDLY_WINDOW_DAYS = 7;

export function calendlyBackend(
    config: CalendlyConfig,
    settings: LiveBookingSettings,
    meta: { now?: () => Date } = {},
): BookingBackend {
    const tz = settings.timezone;
    const eventTypeUri = settings.event_type_uri!;
    const now = meta.now ?? (() => new Date());

    return {
        requiresEmail: true,
        async openTimes(startDate: WallDate, days: number, max: number) {
            const earliest = now().getTime() + 60_000; // Calendly rejects a start in the past
            let from = Math.max(zonedTimeToUtc(startDate, 0, 0, tz).getTime(), earliest);
            const to = zonedTimeToUtc(addDays(startDate, days), 0, 0, tz).getTime();
            const out: Date[] = [];
            while (from < to && out.length < max) {
                const chunkEnd = Math.min(to, from + CALENDLY_WINDOW_DAYS * 86400000 - 60_000);
                const res = await getEventTypeAvailableTimes(config, {
                    eventTypeUri, startTime: new Date(from).toISOString(), endTime: new Date(chunkEnd).toISOString(),
                });
                if (!res.data) throw new Error(res.error || 'Calendly availability failed');
                for (const t of res.data) {
                    if (out.length >= max) break;
                    out.push(new Date(t.start_time));
                }
                from = chunkEnd;
            }
            return out;
        },
        async book(req) {
            const res = await createInvitee(config, {
                eventTypeUri,
                startTime: req.start.toISOString(),
                name: req.name,
                email: req.email!,
                timezone: tz,
                textReminderNumber: req.phone && /^\+[1-9]\d{6,14}$/.test(req.phone) ? req.phone : undefined,
            });
            if (!res.data) {
                if (res.error && /not available|no longer available|unavailable|taken/i.test(res.error)) {
                    return { ok: false, message: TAKEN };
                }
                return { ok: false, message: FAILED };
            }
            return {
                ok: true,
                message: `Booked for ${speakableTime(req.start, tz)}. Confirm the day and time with the caller, `
                    + `and tell them Calendly is emailing a confirmation to ${req.email}.`,
            };
        },
    };
}
