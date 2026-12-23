/**
 * Which workflow actions can run, given what is connected. Safe for client and server.
 * The editor, the templates and the AI builder all use this, so none of them
 * offers an action that would fail on every call.
 */

import { ALLOWED_ACTION_TYPES_LIST } from './constants';

export type ConnectionKey = 'ghl' | 'hubspot' | 'google_calendar' | 'calendly' | 'slack' | 'sms';

/** `unavailable`: nobody can connect it yet, because this deployment has no keys for it */
export type ConnectionState = 'connected' | 'not_connected' | 'unavailable';
export type WorkflowConnections = Record<ConnectionKey, ConnectionState>;

export const CONNECTION_LABELS: Record<ConnectionKey, string> = {
    ghl: 'GoHighLevel',
    hubspot: 'HubSpot',
    google_calendar: 'Google Calendar',
    calendly: 'Calendly',
    slack: 'Slack',
    sms: 'Text messaging',
};

/** Still run in old workflows, but no longer offered: they only wrote a line to the server log */
const RETIRED_ACTIONS = new Set(['gcal_check_availability', 'calendly_check_availability']);

/** send_slack needs nothing here: it also works with a webhook URL typed into the action */
function connectionsFor(actionType: string): ConnectionKey[] {
    if (actionType === 'send_sms') return ['sms'];
    if (actionType === 'calendly_create_booking_link') return ['calendly', 'sms']; // the link is texted
    if (actionType.startsWith('ghl_')) return ['ghl'];
    if (actionType.startsWith('hubspot_')) return ['hubspot'];
    if (actionType.startsWith('gcal_')) return ['google_calendar'];
    if (actionType.startsWith('calendly_')) return ['calendly'];
    return [];
}

/** What stops these actions from running, or null when nothing does */
export function missingConnection(
    actionTypes: string[],
    connections: WorkflowConnections,
): { label: string; state: Exclude<ConnectionState, 'connected'> } | null {
    const needed = actionTypes.flatMap(connectionsFor);
    for (const state of ['unavailable', 'not_connected'] as const) {
        const key = needed.find(k => connections[k] === state);
        if (key) return { label: CONNECTION_LABELS[key], state };
    }
    return null;
}

export function canOfferAction(actionType: string, connections: WorkflowConnections): boolean {
    return !RETIRED_ACTIONS.has(actionType) && !missingConnection([actionType], connections);
}

/** Actions the AI builder may use. It can't know a Slack webhook URL, so Slack must be connected. */
export function aiActionTypes(connections: WorkflowConnections): string[] {
    return ALLOWED_ACTION_TYPES_LIST.filter(type =>
        canOfferAction(type, connections) && (type !== 'send_slack' || connections.slack === 'connected'));
}
