/**
 * Calendly action handlers
 */

import type { WorkflowAction } from '@/types';
import type { CallData, ActionHandlerResult, CalendlyConfig } from './types';
import { resolveTemplate, safeParseInt } from '../executor';
import { getSmsPreflightError, sendSms } from './communication';

const NOT_CONNECTED = 'Calendly not connected. Connect it in Settings.';

/** Calendly answers at most 7 days of busy times per request, starting in the future. */
const MAX_DAYS_AHEAD = 7;

export async function handleCalendlyCheckAvailability(
    action: WorkflowAction,
    _callData: CallData,
    calendlyConfig?: CalendlyConfig,
): Promise<ActionHandlerResult> {
    if (!calendlyConfig?.apiToken || !calendlyConfig?.userUri) {
        return { success: false, error: NOT_CONNECTED };
    }

    const { getUserBusyTimes } = await import('@/lib/integrations/calendly');
    const rawConfig = action.config as Record<string, string>;
    const daysAhead = Math.min(MAX_DAYS_AHEAD, Math.max(1, safeParseInt(rawConfig.days_ahead, MAX_DAYS_AHEAD)));

    const start = new Date(Date.now() + 60_000);
    const end = new Date(start.getTime() + daysAhead * 24 * 60 * 60 * 1000);

    const busyResult = await getUserBusyTimes(
        { apiToken: calendlyConfig.apiToken },
        calendlyConfig.userUri,
        start.toISOString(),
        end.toISOString(),
    );

    if (busyResult.error) {
        return { success: false, error: busyResult.error };
    }

    console.log(`Calendly: ${busyResult.data.length} busy slots in next ${daysAhead}d`);
    return { success: true };
}

export const DEFAULT_BOOKING_LINK_MESSAGE = 'Thanks for calling! Book your appointment here: {{booking_url}}';

/**
 * Create a Calendly scheduling link and text it to the caller via SMS.
 * The message template supports {{booking_url}} plus the usual call variables;
 * if {{booking_url}} is missing from the template, the link is appended.
 */
export async function handleCalendlyCreateBookingLink(
    action: WorkflowAction,
    callData: CallData,
    calendlyConfig?: CalendlyConfig,
): Promise<ActionHandlerResult> {
    if (!calendlyConfig?.apiToken) {
        return { success: false, error: NOT_CONNECTED };
    }

    const { createSchedulingLink, getEventTypes } = await import('@/lib/integrations/calendly');
    const rawConfig = action.config as Record<string, string>;

    // Check SMS delivery up front so we don't create a link nobody receives
    const to = resolveTemplate(rawConfig.to || '{{from_number}}', callData);
    if (!to) {
        return { success: false, error: 'No phone number to text the booking link to' };
    }
    const smsError = getSmsPreflightError(to);
    if (smsError) {
        return { success: false, error: smsError };
    }

    let eventTypeUri = rawConfig.event_type_uri || calendlyConfig.defaultEventTypeUri;
    if (!eventTypeUri && calendlyConfig.userUri) {
        // With a single event type there is nothing to choose
        const types = await getEventTypes({ apiToken: calendlyConfig.apiToken }, calendlyConfig.userUri);
        if (types.error) return { success: false, error: types.error };
        if (types.data.length === 1) eventTypeUri = types.data[0].uri;
    }
    if (!eventTypeUri) {
        return { success: false, error: 'Choose which Calendly event type to book: add its URI to this workflow action.' };
    }

    const linkResult = await createSchedulingLink(
        { apiToken: calendlyConfig.apiToken },
        eventTypeUri,
        Math.max(1, safeParseInt(rawConfig.max_event_count, 1)),
    );

    if (linkResult.error || !linkResult.data) {
        return { success: false, error: linkResult.error || 'Failed to create scheduling link' };
    }

    const bookingUrl = linkResult.data.booking_url;
    const template = rawConfig.message || DEFAULT_BOOKING_LINK_MESSAGE;
    const message = template.includes('{{booking_url}}')
        ? resolveTemplate(template, callData).replaceAll('{{booking_url}}', bookingUrl)
        : `${resolveTemplate(template, callData)} ${bookingUrl}`;

    const smsResult = await sendSms(to, message);
    if (!smsResult.success) {
        return { success: false, error: `Booking link created but SMS failed: ${smsResult.error}` };
    }

    console.log('Calendly booking link sent by SMS');
    return { success: true };
}

export async function handleCalendlyCancelEvent(
    action: WorkflowAction,
    callData: CallData,
    calendlyConfig?: CalendlyConfig,
): Promise<ActionHandlerResult> {
    if (!calendlyConfig?.apiToken) {
        return { success: false, error: NOT_CONNECTED };
    }

    const { cancelEvent } = await import('@/lib/integrations/calendly');
    const rawConfig = action.config as Record<string, string>;

    const eventUuid = resolveTemplate(rawConfig.event_uuid || '', callData).trim() ||
        (callData.metadata?.calendly_event_uuid as string);

    if (!eventUuid) {
        return { success: false, error: 'No Calendly event UUID provided' };
    }

    const reason = rawConfig.cancel_reason
        ? resolveTemplate(rawConfig.cancel_reason, callData)
        : undefined;

    const cancelResult = await cancelEvent(
        { apiToken: calendlyConfig.apiToken },
        eventUuid,
        reason,
    );

    if (!cancelResult.success) {
        return { success: false, error: cancelResult.error };
    }

    console.log(`Calendly event ${eventUuid} canceled`);
    return { success: true };
}
