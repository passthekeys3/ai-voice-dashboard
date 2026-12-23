/**
 * What the GoHighLevel and HubSpot workflow steps share: the checks before a step runs,
 * and how a step's settings and the call decide what to send.
 */

import type { WorkflowAction } from '@/types';
import { calculateAutoTags, calculateLeadScore } from '@/lib/integrations/shared';
import { safeParseInt } from '../executor';
import type { ActionHandlerResult, CallData } from './types';

/** A step's settings as the workflow editor saves them */
type Settings = Record<string, string>;

interface Step<Config> {
    crm: Config;
    settings: Settings;
    call: CallData;
}

type Handler<Config> = (action: WorkflowAction, call: CallData, crm?: Config) => Promise<ActionHandlerResult>;

export const failed = (error: string): ActionHandlerResult => ({ success: false, error });

/** Builds one CRM's steps. Each only runs once the CRM is connected, and once what it needs has been found. */
export function crmSteps<Config, Contact>(name: string, isConnected: (crm: Config) => boolean, findContact: (crm: Config, phone: string) => Promise<Contact | null>) {
    /** Needs only the CRM */
    const withCrm = (run: (step: Step<Config>) => Promise<ActionHandlerResult>): Handler<Config> =>
        async (action, call, crm) => {
            if (!crm || !isConnected(crm)) return failed(`${name} not configured`);
            const result = await run({ crm, call, settings: action.config as Settings });
            return result.success ? { success: true } : { success: false, error: result.error };
        };

    /** Needs the other person's phone number */
    const withPhone = (run: (step: Step<Config> & { phone: string }) => Promise<ActionHandlerResult>) =>
        withCrm(async (step) => {
            const phone = step.call.direction === 'inbound' ? step.call.from_number : step.call.to_number;
            return phone ? run({ ...step, phone }) : failed('No phone number available');
        });

    /** Needs the other person to be in the CRM already */
    const withContact = (run: (step: Step<Config> & { contact: Contact }) => Promise<ActionHandlerResult>) =>
        withPhone(async (step) => {
            const contact = await findContact(step.crm, step.phone);
            return contact ? run({ ...step, contact }) : failed('Contact not found');
        });

    return { withCrm, withPhone, withContact };
}

const list = (value: string | undefined): string[] => (value ? value.split(',').map((item) => item.trim()).filter(Boolean) : []);

export const feeling = (call: CallData): 'positive' | 'negative' | null => {
    const sentiment = call.sentiment?.toLowerCase();
    if (sentiment?.includes('positive')) return 'positive';
    return sentiment?.includes('negative') ? 'negative' : null;
};

/** Tags for the "add tags" step */
export function tagsForCall(settings: Settings, call: CallData): string[] {
    return calculateAutoTags(call, {
        always_add: list(settings.always_add),
        sentiment_tags: { positive: list(settings.positive_tags), negative: list(settings.negative_tags), neutral: [] },
        duration_tags: {
            short: { max_seconds: 30, tags: list(settings.short_call_tags) },
            long: { min_seconds: 300, tags: list(settings.long_call_tags) },
        },
    });
}

/** Tags for the "create or update contact" step */
export function tagsForContact(settings: Settings, call: CallData): string[] {
    const mood = feeling(call);
    const tags = [
        ...list(settings.default_tags),
        ...(call.direction === 'inbound' ? ['inbound-call'] : []),
        ...(mood ? [`${mood}-sentiment`] : []),
    ];
    return tags.length > 0 ? tags : ['ai-voice-call'];
}

export function scoreForCall(settings: Settings, call: CallData): number {
    return calculateLeadScore(call, {
        positive_sentiment: safeParseInt(settings.positive_sentiment_score, 25),
        negative_sentiment: safeParseInt(settings.negative_sentiment_score, -15),
        long_call: safeParseInt(settings.long_call_score, 20),
        short_call: safeParseInt(settings.short_call_score, -10),
        base_score: safeParseInt(settings.base_score, 50),
    });
}

/** Moves the contact to the pipeline stage that fits how the call went */
export async function moveToStage(
    settings: Settings,
    call: CallData,
    move: (pipelineId: string, stageId: string, dealName: string) => Promise<ActionHandlerResult>,
): Promise<ActionHandlerResult> {
    if (!settings.pipeline_id) return failed('Pipeline ID not configured');
    const mood = feeling(call);
    const stageId = (mood && settings[`${mood}_stage_id`]) || settings.default_stage_id;
    if (!stageId) return failed('No matching stage found');
    return move(settings.pipeline_id, stageId, `${call.agent_name || 'AI'} Call Lead`);
}

export const noteOptions = (settings: Settings) => ({
    includeTranscript: settings.include_transcript !== 'false',
    maxTranscriptLength: settings.max_transcript_length ? safeParseInt(settings.max_transcript_length, 5000) : undefined,
});

export const defaultTitle = (call: CallData) => `${call.agent_name || 'AI'} Call Follow-up`;
export const defaultNotes = (call: CallData) => `Booked automatically after ${call.direction} call with ${call.agent_name || 'AI agent'}`;
