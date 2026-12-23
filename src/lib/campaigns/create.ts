/**
 * Create an outbound campaign: one scheduled call per contact. Used by the dashboard and by
 * the AI assistant tools.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthUser, CallCampaign } from '@/types';
import { isValidUuid } from '@/lib/validation';
import { detectTimezone } from '@/lib/timezone/detector';
import {
    cleanContacts,
    lastCallTime,
    planCallTimes,
    DEFAULT_CALLS_PER_BATCH,
    MAX_CALLS_PER_BATCH,
    MAX_CAMPAIGN_CONTACTS,
} from '@/lib/campaigns/contacts';
import { findBlockedNumbers, DNC_LOOKUP_FAILED_MESSAGE } from '@/lib/dnc/list';
import { ServiceError } from '@/lib/service-error';

const INSERT_CHUNK = 500;
/** Furthest ahead a campaign may start; the scheduler skips calls 36h late, not early. */
const MAX_START_AHEAD_MS = 60 * 24 * 60 * 60 * 1000;

export interface CreatedCampaign {
    campaign: CallCampaign;
    summary: {
        scheduled: number;
        skipped_invalid: number;
        skipped_duplicates: number;
        skipped_do_not_call: number;
        last_call_at?: string;
    };
}

/** With `draft`, the campaign is saved paused: nobody is called until someone resumes it. */
export async function createCampaign(
    supabase: SupabaseClient,
    user: Pick<AuthUser, 'id' | 'agency'>,
    body: Record<string, unknown>,
    { draft = false }: { draft?: boolean } = {},
): Promise<CreatedCampaign> {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 120) {
        throw new ServiceError(400, 'Campaign name is required (120 characters max)');
    }

    const agentId = body.agent_id;
    if (typeof agentId !== 'string' || !isValidUuid(agentId)) {
        throw new ServiceError(400, 'A valid agent is required');
    }

    const fromNumberId = body.from_number_id ?? null;
    if (fromNumberId !== null && (typeof fromNumberId !== 'string' || !isValidUuid(fromNumberId))) {
        throw new ServiceError(400, 'Invalid phone number');
    }

    if (body.consent_confirmed !== true) {
        throw new ServiceError(400, 'Confirm that every contact agreed to be called before starting a campaign');
    }

    const perBatchRaw = body.calls_per_batch ?? DEFAULT_CALLS_PER_BATCH;
    const callsPerBatch = Number(perBatchRaw);
    if (!Number.isInteger(callsPerBatch) || callsPerBatch < 1 || callsPerBatch > MAX_CALLS_PER_BATCH) {
        throw new ServiceError(400, `Calls per batch must be between 1 and ${MAX_CALLS_PER_BATCH}`);
    }

    const now = new Date();
    let startsAt = now;
    if (body.starts_at !== undefined && body.starts_at !== null && body.starts_at !== '') {
        const parsed = new Date(String(body.starts_at));
        if (Number.isNaN(parsed.getTime())) {
            throw new ServiceError(400, 'Invalid start time');
        }
        if (parsed.getTime() > now.getTime() + MAX_START_AHEAD_MS) {
            throw new ServiceError(400, 'Start time must be within 60 days');
        }
        startsAt = parsed < now ? now : parsed;
    }

    if (!Array.isArray(body.contacts) || body.contacts.length === 0) {
        throw new ServiceError(400, 'Add at least one contact');
    }
    if (body.contacts.length > MAX_CAMPAIGN_CONTACTS * 2) {
        throw new ServiceError(400, `Up to ${MAX_CAMPAIGN_CONTACTS} contacts per campaign`);
    }
    const cleaned = cleanContacts(body.contacts as { phone?: unknown; name?: unknown; variables?: unknown }[]);
    if (cleaned.contacts.length === 0) {
        throw new ServiceError(400, 'None of the contacts has a valid phone number', { issues: cleaned.issues.slice(0, 20) });
    }
    if (cleaned.truncated > 0) {
        throw new ServiceError(400, `Up to ${MAX_CAMPAIGN_CONTACTS} contacts per campaign`);
    }

    const { data: agent } = await supabase
        .from('agents')
        .select('id, provider')
        .eq('id', agentId)
        .eq('agency_id', user.agency.id)
        .single();
    if (!agent) throw new ServiceError(404, 'Agent not found');
    if (agent.provider === 'elevenlabs') {
        throw new ServiceError(400, 'ElevenLabs agents cannot place outbound calls');
    }

    // Caller ID: the picked number, or one assigned to the agent
    const { data: numbers } = await supabase
        .from('phone_numbers')
        .select('id, agent_id, outbound_agent_id, status')
        .eq('agency_id', user.agency.id)
        .eq('status', 'active');
    const activeNumbers = numbers ?? [];
    let resolvedFromId: string | null = null;
    if (fromNumberId) {
        if (!activeNumbers.some((n) => n.id === fromNumberId)) {
            throw new ServiceError(404, 'Phone number not found');
        }
        resolvedFromId = fromNumberId;
    } else {
        const fallback = activeNumbers.find((n) => n.outbound_agent_id === agentId)
            ?? activeNumbers.find((n) => n.agent_id === agentId);
        if (!fallback && agent.provider !== 'bland') {
            throw new ServiceError(400, 'Pick a phone number to call from, or assign one to this agent for outbound calls');
        }
        resolvedFromId = fallback?.id ?? null;
    }

    // Do-not-call list: drop listed contacts before anything is created. If the list
    // cannot be read, create nothing (fail closed).
    let blocked: Set<string>;
    try {
        blocked = await findBlockedNumbers(supabase, user.agency.id, cleaned.contacts.map((c) => c.phone));
    } catch (err) {
        console.error('Do-not-call lookup failed:', err instanceof Error ? err.message : 'Unknown error');
        throw new ServiceError(503, DNC_LOOKUP_FAILED_MESSAGE, { code: 'do_not_call_check_failed' });
    }
    const contacts = cleaned.contacts.filter((c) => !blocked.has(c.phone));
    const skippedDoNotCall = cleaned.contacts.length - contacts.length;
    if (contacts.length === 0) {
        throw new ServiceError(400, 'Every contact is on your do-not-call list, so there is nobody to call.', {
            code: 'do_not_call',
            skipped_do_not_call: skippedDoNotCall,
        });
    }

    const { data: campaign, error: campaignError } = await supabase
        .from('call_campaigns')
        .insert({
            agency_id: user.agency.id,
            agent_id: agentId,
            from_number_id: resolvedFromId,
            name,
            status: draft ? 'paused' : 'active',
            calls_per_batch: callsPerBatch,
            total_contacts: contacts.length,
            starts_at: startsAt.toISOString(),
            created_by: user.id,
        })
        .select()
        .single();

    if (campaignError || !campaign) {
        console.error('Campaign create error:', campaignError?.code);
        throw new ServiceError(500, 'Failed to create campaign');
    }

    const timeZones = contacts.map((contact) => detectTimezone(contact.phone));
    const times = planCallTimes(timeZones, startsAt, callsPerBatch, user.agency.calling_window);
    const rows = contacts.map((contact, i) => ({
        agency_id: user.agency.id,
        agent_id: agentId,
        campaign_id: campaign.id,
        from_number_id: resolvedFromId,
        to_number: contact.phone,
        contact_name: contact.name ?? null,
        scheduled_at: times[i].toISOString(),
        status: draft ? 'paused' : 'pending',
        metadata: {
            campaign_id: campaign.id,
            ...(contact.variables ? { variables: contact.variables } : {}),
        },
        lead_timezone: timeZones[i],
        trigger_source: 'campaign',
        created_by: user.id,
    }));

    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        const { error: insertError } = await supabase
            .from('scheduled_calls')
            .insert(rows.slice(i, i + INSERT_CHUNK));
        if (insertError) {
            console.error('Campaign contacts insert error:', insertError.code);
            // Roll back: deleting the campaign cascades to any inserted calls
            await supabase.from('call_campaigns').delete().eq('id', campaign.id);
            throw new ServiceError(500, 'Failed to schedule campaign calls');
        }
    }

    return {
        campaign,
        summary: {
            scheduled: rows.length,
            skipped_invalid: cleaned.issues.length,
            skipped_duplicates: cleaned.duplicates,
            skipped_do_not_call: skippedDoNotCall,
            last_call_at: lastCallTime(times)?.toISOString(),
        },
    };
}
