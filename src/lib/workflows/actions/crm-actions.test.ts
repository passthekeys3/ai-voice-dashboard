import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkflowAction } from '@/types';
import type { CallData } from './types';

process.env.TZ = 'UTC'; // HubSpot meetings are set at an hour of the server's day

/** Every CRM step, over the calls and settings that change what it does. The snapshot holds what each sends to the CRM. */
const oneLine = (value: unknown) => JSON.stringify(value, (_key, v) =>
    (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
let sent: unknown[] = [];
let contact: { id: string; tags: string[] } | null;
let works = true;

const send = (name: string, reply: () => unknown) => vi.fn(async (_config: unknown, ...args: unknown[]) => {
    sent.push([name, ...args]);
    return reply();
});
const outcome = () => (works ? { success: true } : { success: false, error: 'CRM said no' });
const names = (list: string[]) => Object.fromEntries(list.map((name) => [name, send(name, outcome)]));
const contacts = () => ({
    searchContactByPhone: send('searchContactByPhone', () => contact),
    createContact: send('createContact', () => (works ? { id: 'new' } : null)),
});

vi.mock('@/lib/integrations/ghl', async (original) => ({
    ...(await original<object>()),
    ...contacts(),
    ...names(['logCallToGHL', 'updateContactTags', 'updateContactPipeline', 'updateContactCustomField', 'bookNextAvailableAppointment', 'cancelAppointment', 'upsertContact', 'addCallNoteToContact', 'triggerContactWorkflow']),
}));
vi.mock('@/lib/integrations/hubspot', async (original) => ({
    ...(await original<object>()),
    ...contacts(),
    ...names(['logCallToHubSpot', 'updateContact', 'updateContactTags', 'updateContactPipeline', 'updateContactProperty', 'bookNextAvailableMeeting', 'cancelMeeting', 'upsertContact', 'addCallNoteToContact', 'triggerWorkflow']),
}));

const ghl = await import('./ghl');
const hubspot = await import('./hubspot');

const call: CallData = {
    call_id: 'c1', agent_id: 'a1', agent_name: 'Riley', status: 'completed', direction: 'inbound', duration_seconds: 400,
    cost_cents: 12, from_number: '+15550001', to_number: '+15550002', transcript: 'Hello', recording_url: 'https://r', summary: 'Asked about prices',
    sentiment: 'Positive', started_at: '2026-01-05T10:00:00.000Z', metadata: { appointment_id: 'appt', meeting_id: 'meet' },
};
const CALLS: Record<string, CallData> = {
    'good long inbound': call,
    'bad short outbound': { ...call, direction: 'outbound', sentiment: 'negative', duration_seconds: 10 },
    'plain with little known': { ...call, sentiment: undefined, duration_seconds: 60, agent_name: undefined, summary: undefined, metadata: undefined },
    'no number': { ...call, from_number: undefined },
};
const FILLED = {
    tags: 'one, two', always_add: 'always, call', positive_tags: 'happy', negative_tags: 'sad,,', short_call_tags: 'short', long_call_tags: 'long',
    pipeline_id: 'p1', default_stage_id: 's-default', positive_stage_id: 's-good', negative_stage_id: 's-bad',
    positive_sentiment_score: '30', negative_sentiment_score: 'x', long_call_score: '5', short_call_score: '0', base_score: '40', custom_field_key: 'score', property_name: 'score',
    calendar_id: 'cal', appointment_title: 'Call with {{agent_name}}', meeting_title: 'Call with {{agent_name}}', days_ahead: '3', duration_minutes: '45', preferred_hour: '9', timezone: 'America/New_York', notes: 'N {{summary}}', description: 'D {{summary}}',
    appointment_id: 'from-config', meeting_id: 'from-config', first_name: 'Sam', last_name: 'Lee', default_tags: 'a, b,', lead_status: 'OPEN', positive_lead_status: 'WARM', negative_lead_status: 'COLD', default_lead_status: 'NEW',
    custom_property_name: 'prop', custom_property_value: 'V {{direction}}', workflow_id: 'w1', field_key: 'f1', value_template: 'F {{direction}}', custom_field_value: 'C {{direction}}', source: 'Website', include_transcript: 'false', max_transcript_length: '900',
};

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-01-05T12:00:00Z'), toFake: ['Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    works = true;
    contact = { id: 'k1', tags: ['old', 'always'] };
});

describe.each([
    ['ghl', ghl, { apiKey: 'k', locationId: 'l' }],
    ['hubspot', hubspot, { accessToken: 't' }],
] as const)('%s steps', (_crm, handlers, config) => {
    it.each(Object.keys(handlers))('%s', async (name) => {
        type Handler = (action: WorkflowAction, call: CallData, config?: unknown) => Promise<unknown>;
        const handler = (handlers as unknown as Record<string, Handler>)[name];
        const run = async (settings: Record<string, string>, data: CallData, given: unknown = config) => {
            sent = [];
            const result = await handler({ type: 'x', config: settings } as unknown as WorkflowAction, data, given);
            return oneLine({ result, sent });
        };

        const log: Record<string, unknown> = { 'not connected': await run(FILLED, call, {}) };
        for (const [label, data] of Object.entries(CALLS)) {
            log[`${label}, all settings`] = await run(FILLED, data);
            log[`${label}, no settings`] = await run({}, data);
        }
        contact = null;
        log['no contact yet'] = await run(FILLED, call);
        contact = { id: 'k1', tags: ['old'] };
        works = false;
        log['CRM refuses'] = await run(FILLED, call);
        contact = null;
        log['CRM refuses a new contact'] = await run(FILLED, call);
        expect(log).toMatchSnapshot();
    });
});
