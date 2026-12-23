/**
 * GHL Calendar & Appointment operations.
 */

import { type GHLConfig, ghlFetch } from './shared';
import { searchContactByPhone, createContact } from './contacts';
import { CALL_SOURCE } from '../contact-source';

// ── Types ────────────────────────────────────────────────

export interface GHLCalendar {
    id: string;
    name: string;
    description?: string;
    locationId: string;
    teamMembers?: { userId: string; priority?: number }[];
    isActive?: boolean;
    /** Appointment length, in `slotDurationUnit` (minutes unless it says hours) */
    slotDuration?: number;
    slotDurationUnit?: 'mins' | 'hours';
}

export interface GHLAppointment {
    id: string;
    calendarId: string;
    contactId: string;
    title?: string;
    startTime: string;
    endTime: string;
    status: 'confirmed' | 'showed' | 'noshow' | 'cancelled' | 'invalid' | 'new';
    assignedUserId?: string;
    address?: string;
    notes?: string;
}

// ── Functions ────────────────────────────────────────────

/** Get all calendars for a location */
export async function getCalendars(config: GHLConfig): Promise<GHLCalendar[]> {
    const data = await ghlFetch<{ calendars: GHLCalendar[] }>(config, '/calendars/', {
        calendar: true,
        params: { locationId: config.locationId },
    });
    return data?.calendars || [];
}

/** Appointment length GHL uses for this calendar, or null if it can't be read */
export async function getCalendarDurationMinutes(config: GHLConfig, calendarId: string): Promise<number | null> {
    const data = await ghlFetch<{ calendar: GHLCalendar }>(config, `/calendars/${encodeURIComponent(calendarId)}`, { calendar: true });
    return data?.calendar ? calendarDurationMinutes(data.calendar) : null;
}

export function calendarDurationMinutes(calendar: GHLCalendar): number {
    const length = calendar.slotDuration || 30; // GHL's own default
    return calendar.slotDurationUnit === 'hours' ? length * 60 : length;
}

/** GHL refuses a free-slots range over 31 days */
const MAX_SLOT_RANGE_MS = 30 * 86_400_000;

/**
 * Open start times on a calendar, earliest first, or null if GHL didn't answer.
 * GHL groups them by day: { "2026-01-05": { slots: ["2026-01-05T10:00:00-05:00"] } }.
 */
export async function getCalendarFreeSlots(
    config: GHLConfig,
    calendarId: string,
    startDate: Date,
    endDate: Date,
    timezone?: string,
): Promise<Date[] | null> {
    const out: Date[] = [];
    for (let from = startDate.getTime(); from < endDate.getTime(); from += MAX_SLOT_RANGE_MS) {
        const params: Record<string, string> = {
            startDate: String(from),
            endDate: String(Math.min(from + MAX_SLOT_RANGE_MS, endDate.getTime())),
        };
        if (timezone) params.timezone = timezone;
        const data = await ghlFetch<Record<string, { slots?: string[] } | string>>(
            config, `/calendars/${encodeURIComponent(calendarId)}/free-slots`, { calendar: true, params },
        );
        if (!data) return null;
        // The reply can also carry a traceId string next to the days
        for (const day of Object.values(data)) {
            if (typeof day !== 'object' || !Array.isArray(day?.slots)) continue;
            for (const slot of day.slots) {
                const start = new Date(slot);
                if (!Number.isNaN(start.getTime())) out.push(start);
            }
        }
    }
    const unique = [...new Set(out.map(d => d.getTime()))].sort((x, y) => x - y);
    return unique.map(t => new Date(t));
}

/** Create an appointment */
export async function createAppointment(
    config: GHLConfig,
    appointment: {
        calendarId: string;
        contactId: string;
        startTime: string;
        endTime: string;
        title?: string;
        status?: 'confirmed' | 'new';
        notes?: string;
    },
): Promise<{ success: boolean; appointmentId?: string; error?: string }> {
    const data = await ghlFetch<{ id?: string; appointment?: { id: string } }>(config, '/calendars/events/appointments', {
        method: 'POST',
        calendar: true,
        body: {
            calendarId: appointment.calendarId,
            locationId: config.locationId,
            contactId: appointment.contactId,
            startTime: appointment.startTime,
            endTime: appointment.endTime,
            title: appointment.title || 'AI Voice Call Follow-up',
            description: appointment.notes,
            appointmentStatus: appointment.status || 'new',
            toNotify: true, // run the location's own confirmation automations
        },
    });

    return data
        ? { success: true, appointmentId: data.id || data.appointment?.id }
        : { success: false, error: 'Failed to create appointment' };
}

/** Update an existing appointment */
export async function updateAppointment(
    config: GHLConfig,
    appointmentId: string,
    updates: {
        startTime?: string;
        endTime?: string;
        title?: string;
        status?: 'confirmed' | 'showed' | 'noshow' | 'cancelled' | 'invalid' | 'new';
        assignedUserId?: string;
        address?: string;
    },
): Promise<{ success: boolean; error?: string }> {
    const result = await ghlFetch(config, `/calendars/events/appointments/${appointmentId}`, {
        method: 'PUT',
        calendar: true,
        body: updates as Record<string, unknown>,
    });
    return result ? { success: true } : { success: false, error: 'Failed to update appointment' };
}

/** Cancel an appointment */
export async function cancelAppointment(
    config: GHLConfig,
    appointmentId: string,
): Promise<{ success: boolean; error?: string }> {
    return updateAppointment(config, appointmentId, { status: 'cancelled' });
}

/** Get an appointment by ID */
export async function getAppointment(
    config: GHLConfig,
    appointmentId: string,
): Promise<GHLAppointment | null> {
    return ghlFetch<GHLAppointment>(config, `/calendars/events/appointments/${appointmentId}`, { calendar: true });
}

/** Book an appointment using the next available slot (high-level helper) */
export async function bookNextAvailableAppointment(
    config: GHLConfig,
    params: {
        phoneNumber: string;
        calendarId: string;
        title?: string;
        daysAhead?: number;
        timezone?: string;
        /** Defaults to the calendar's own appointment length */
        appointmentDurationMinutes?: number;
        notes?: string;
    },
): Promise<{ success: boolean; appointmentId?: string; contactId?: string; startTime?: string; error?: string }> {
    try {
        let contact = await searchContactByPhone(config, params.phoneNumber);
        if (!contact) {
            contact = await createContact(config, {
                phone: params.phoneNumber,
                source: CALL_SOURCE,
                tags: ['ai-voice-call', 'appointment-booked'],
            });
        }
        if (!contact) return { success: false, error: 'Failed to find or create contact' };

        const now = new Date();
        const slots = await getCalendarFreeSlots(
            config, params.calendarId, now, new Date(now.getTime() + (params.daysAhead || 7) * 86_400_000), params.timezone,
        );
        if (!slots) return { success: false, contactId: contact.id, error: 'Could not read the GoHighLevel calendar' };
        const start = slots[0];
        if (!start) return { success: false, contactId: contact.id, error: 'No available slots found' };

        const duration = params.appointmentDurationMinutes
            || await getCalendarDurationMinutes(config, params.calendarId) || 30;

        const result = await createAppointment(config, {
            calendarId: params.calendarId,
            contactId: contact.id,
            startTime: start.toISOString(),
            endTime: new Date(start.getTime() + duration * 60_000).toISOString(),
            title: params.title,
            status: 'confirmed',
            notes: params.notes,
        });

        return result.success
            ? { success: true, appointmentId: result.appointmentId, contactId: contact.id, startTime: start.toISOString() }
            : { success: false, contactId: contact.id, error: 'Failed to book appointment' };
    } catch (error) {
        console.error('GHL bookNextAvailableAppointment error:', error instanceof Error ? error.message : 'Unknown error');
        return { success: false, error: 'Failed to book appointment' };
    }
}
