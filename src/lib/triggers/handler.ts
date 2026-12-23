/**
 * Shared Trigger Call Handler
 *
 * Extracted shared logic used by all trigger-call routes:
 *   - /api/trigger-call (generic API)
 *   - /api/ghl/trigger-call (GoHighLevel)
 *   - /api/hubspot/trigger-call (HubSpot)
 *
 * Each route handles its own auth and agency lookup, then delegates
 * to handleTriggerCall() for agent resolution through call initiation.
 */

import { blandKnowledgeBaseTools } from '@/lib/providers/bland-kb';
import { NextResponse } from 'next/server';
import type { VoiceProvider, CallingWindowConfig } from '@/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveFromNumber } from '@/lib/calls/from-number';
import { initiateCall, type CallInitiationParams } from '@/lib/calls/initiate';
import { normalizePhoneToE164 } from '@/lib/validation/phone';
import { detectTimezone } from '@/lib/timezone/detector';
import { nextAllowedCallTime } from '@/lib/timezone/calling-window';
import { applyExperiment } from '@/lib/experiments/apply';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { isOnDoNotCallList, DNC_BLOCKED_MESSAGE, DNC_LOOKUP_FAILED_MESSAGE } from '@/lib/dnc/list';

export interface TriggerContext {
    supabase: SupabaseClient;
    agencyId: string;
    triggerSource: 'api_trigger' | 'ghl_trigger' | 'hubspot_trigger';
    triggerConfig?: { enabled?: boolean; default_agent_id?: string };
    callingWindow: CallingWindowConfig | null;
    // Validated payload fields
    phoneNumber: string;
    contactName?: string;
    agentId?: string;
    fromNumber?: string;
    scheduledAt?: string;
    metadata?: Record<string, unknown>;
    // CRM-specific fields
    crmContactId?: string;
    crmContactIdField?: string; // e.g., 'ghl_contact_id', 'hubspot_contact_id'
    logTable: string; // e.g., 'api_trigger_log', 'ghl_trigger_log', 'hubspot_trigger_log'
    // Extra metadata fields to include in call initiation (e.g., ghl_location_id, hubspot_portal_id)
    extraCallMetadata?: Record<string, unknown>;
    // Original request payload for logging
    requestPayload: Record<string, unknown>;
}

/**
 * Shared handler for all trigger-call routes.
 *
 * Executes: agent resolution -> timezone detection -> calling window check ->
 * provider key resolution -> schedule or initiate call -> log and respond.
 */
export async function handleTriggerCall(ctx: TriggerContext): Promise<NextResponse> {
    const {
        supabase,
        agencyId,
        triggerSource,
        triggerConfig,
        callingWindow,
        phoneNumber,
        contactName,
        metadata,
        crmContactId,
        crmContactIdField,
        logTable,
        extraCallMetadata,
        requestPayload,
    } = ctx;

    // Build the CRM contact ID field for scheduled_calls and log entries
    const crmFields: Record<string, string> = {};
    if (crmContactId && crmContactIdField) {
        crmFields[crmContactIdField] = crmContactId;
    }

    // ---- 1. Verify trigger is enabled (if triggerConfig provided) ----
    if (triggerConfig && !triggerConfig.enabled) {
        return NextResponse.json(
            { error: `${formatSourceLabel(triggerSource)} trigger is not enabled for this agency` },
            { status: 403 },
        );
    }

    // ---- 1b. The number to call from, when the request names one ----
    let fromNumberId: string | null = null;
    let fromNumberAgentId: string | null = null;
    if (ctx.fromNumber) {
        const normalized = normalizePhoneToE164(ctx.fromNumber);
        const { data: row } = 'error' in normalized ? { data: null } : await supabase
            .from('phone_numbers')
            .select('id, outbound_agent_id')
            .eq('phone_number', normalized.phone)
            .eq('agency_id', agencyId)
            .eq('status', 'active')
            .maybeSingle();
        if (!row) {
            return NextResponse.json({ error: 'from_number is not one of your active phone numbers.' }, { status: 400 });
        }
        fromNumberId = row.id;
        fromNumberAgentId = row.outbound_agent_id;
    }

    // ---- 2. Agent resolution (3-step) ----
    let agentId = ctx.agentId;
    let agentRecord: { id: string; external_id: string; provider: string; name: string; client_id: string | null; config?: unknown } | null = null;

    // Step 1: Explicit agent_id provided
    if (agentId) {
        const { data: agent } = await supabase
            .from('agents')
            .select('id, external_id, provider, name, client_id, config')
            .eq('id', agentId)
            .eq('agency_id', agencyId)
            .single();
        agentRecord = agent;
    }

    // Step 2: Fall back to default_agent_id from trigger config
    if (!agentRecord && triggerConfig?.default_agent_id) {
        agentId = triggerConfig.default_agent_id;
        const { data: agent } = await supabase
            .from('agents')
            .select('id, external_id, provider, name, client_id, config')
            .eq('id', agentId)
            .eq('agency_id', agencyId)
            .single();
        agentRecord = agent;
    }

    // Step 3: Fall back to outbound agent assigned to the from_number
    if (!agentRecord && fromNumberAgentId) {
        const { data: agent } = await supabase
            .from('agents')
            .select('id, external_id, provider, name, client_id, config')
            .eq('id', fromNumberAgentId)
            .eq('agency_id', agencyId)
            .single();
        agentRecord = agent;
    }

    if (!agentRecord) {
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            error_message: 'No agent could be resolved. Provide agent_id or set a default agent in Settings.',
            request_payload: requestPayload,
        });
        return NextResponse.json(
            { error: 'No agent configured. Provide agent_id or set a default agent in Settings.' },
            { status: 400 },
        );
    }

    // ---- 2b. Do-not-call list (covers both the scheduled and the immediate branch below) ----
    // Fail closed: if the list cannot be read, the call is neither scheduled nor placed.
    let onDncList: boolean;
    try {
        onDncList = await isOnDoNotCallList(supabase, agencyId, phoneNumber);
    } catch (err) {
        console.error(`${triggerSource} do-not-call lookup failed:`, err instanceof Error ? err.message : 'Unknown error');
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            error_message: DNC_LOOKUP_FAILED_MESSAGE,
            request_payload: requestPayload,
        });
        return NextResponse.json({ error: DNC_LOOKUP_FAILED_MESSAGE, code: 'do_not_call_check_failed' }, { status: 503 });
    }
    if (onDncList) {
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            error_message: DNC_BLOCKED_MESSAGE,
            request_payload: requestPayload,
        });
        return NextResponse.json({ error: DNC_BLOCKED_MESSAGE, code: 'do_not_call' }, { status: 403 });
    }

    // ---- 3. Lead timezone detection ----
    const leadTimezone = detectTimezone(phoneNumber);

    // ---- 4. Calling hours + scheduling logic ----
    // A call outside the agency's calling hours waits for them, whether it was asked for now or later
    const requestedAt = ctx.scheduledAt ? new Date(ctx.scheduledAt) : new Date();
    const movedTo = nextAllowedCallTime(callingWindow, leadTimezone, requestedAt);
    const scheduledAt = movedTo ?? (ctx.scheduledAt ? requestedAt : null);

    // ---- 5. Provider API key resolution ----
    const resolvedKeys = await resolveProviderApiKeys(supabase, agencyId, agentRecord.client_id);
    const providerApiKey = getProviderKey(resolvedKeys, agentRecord.provider as VoiceProvider);

    if (!providerApiKey) {
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            lead_timezone: leadTimezone ?? undefined,
            error_message: 'Voice provider API key not configured',
            request_payload: requestPayload,
        });
        return NextResponse.json(
            { error: 'Voice provider API key not configured' },
            { status: 400 },
        );
    }

    // ---- 5b. Caller ID: Retell and Vapi refuse outbound calls without one ----
    const fromNumber = await resolveFromNumber(supabase, {
        agencyId,
        agentId: agentRecord.id,
        provider: agentRecord.provider as VoiceProvider,
        fromNumberId,
    });
    if (!fromNumber && (agentRecord.provider === 'retell' || agentRecord.provider === 'vapi')) {
        const message = `${agentRecord.name} has no phone number to call from. Set one for outbound calls on the Phone numbers page.`;
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            error_message: message,
            request_payload: requestPayload,
        });
        return NextResponse.json({ error: message }, { status: 400 });
    }

    // ---- 6. If scheduling: insert scheduled_call, log, return ----
    if (scheduledAt) {
        const { data: scheduledCall, error: schedError } = await supabase
            .from('scheduled_calls')
            .insert({
                agency_id: agencyId,
                agent_id: agentRecord.id,
                to_number: phoneNumber,
                contact_name: contactName,
                scheduled_at: scheduledAt.toISOString(),
                lead_timezone: leadTimezone,
                original_scheduled_at: requestedAt.toISOString(),
                timezone_delayed: movedTo !== null,
                trigger_source: triggerSource,
                from_number_id: fromNumberId,
                ...crmFields,
                metadata,
            })
            .select('id')
            .single();

        if (schedError) {
            console.error(`${triggerSource} schedule error:`, schedError.code);
            return NextResponse.json({ error: 'Failed to schedule call' }, { status: 500 });
        }

        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'scheduled',
            scheduled_call_id: scheduledCall?.id,
            lead_timezone: leadTimezone ?? undefined,
            timezone_delayed: movedTo !== null,
            scheduled_at: scheduledAt.toISOString(),
            request_payload: requestPayload,
        });

        return NextResponse.json({
            success: true,
            status: 'scheduled',
            scheduled_at: scheduledAt.toISOString(),
            lead_timezone: leadTimezone,
            agent: agentRecord.name,
            scheduled_call_id: scheduledCall?.id,
        });
    }

    // ---- 7. Immediate call: A/B experiment, initiateCall, tracking, log ----
    let callInitParams: CallInitiationParams = {
        provider: agentRecord.provider as VoiceProvider,
        providerApiKey,
        externalAgentId: agentRecord.external_id,
        toNumber: phoneNumber,
        fromNumber,
        knowledgeBaseTools: agentRecord.provider === 'bland' ? blandKnowledgeBaseTools(agentRecord.config) : undefined,
        metadata: {
            ...crmFields,
            ...(extraCallMetadata || {}),
            contact_name: contactName,
            lead_timezone: leadTimezone,
            trigger_source: triggerSource,
            ...(metadata || {}),
        },
    };

    // Apply A/B experiment traffic splitting (if a running experiment exists for this agent)
    const experimentResult = await applyExperiment({
        agentId: agentRecord.id,
        agencyId,
        callParams: callInitParams,
    });
    callInitParams = experimentResult.callParams;

    const callResult = await initiateCall(callInitParams);

    if (!callResult.success) {
        await logTrigger(supabase, logTable, {
            agency_id: agencyId,
            phone_number: phoneNumber,
            agent_id: agentRecord.id,
            ...crmFields,
            contact_name: contactName,
            status: 'failed',
            lead_timezone: leadTimezone ?? undefined,
            error_message: callResult.error,
            request_payload: requestPayload,
        });
        return NextResponse.json(
            { error: callResult.error || 'Failed to initiate call' },
            { status: 500 },
        );
    }

    // Insert into scheduled_calls as completed for tracking
    const { data: scheduledCall } = await supabase
        .from('scheduled_calls')
        .insert({
            agency_id: agencyId,
            agent_id: agentRecord.id,
            to_number: phoneNumber,
            contact_name: contactName,
            scheduled_at: new Date().toISOString(),
            status: 'completed',
            external_call_id: callResult.callId,
            completed_at: new Date().toISOString(),
            lead_timezone: leadTimezone,
            trigger_source: triggerSource,
            ...crmFields,
            metadata,
        })
        .select('id')
        .single();

    await logTrigger(supabase, logTable, {
        agency_id: agencyId,
        phone_number: phoneNumber,
        agent_id: agentRecord.id,
        ...crmFields,
        contact_name: contactName,
        status: 'initiated',
        scheduled_call_id: scheduledCall?.id,
        lead_timezone: leadTimezone ?? undefined,
        request_payload: requestPayload,
    });

    return NextResponse.json({
        success: true,
        status: 'initiated',
        call_id: callResult.callId,
        lead_timezone: leadTimezone,
        agent: agentRecord.name,
    });
}

/**
 * Log a trigger event to the specified log table.
 */
async function logTrigger(
    supabase: SupabaseClient,
    table: string,
    log: Record<string, unknown>,
): Promise<void> {
    try {
        const { error } = await supabase.from(table).insert(log);
        if (error) console.error(`Failed to log trigger to ${table}:`, error.code);
    } catch (err) {
        console.error(`Failed to log trigger to ${table}:`, err instanceof Error ? err.message : 'Unknown');
    }
}

/**
 * Format trigger source for user-facing error messages.
 */
function formatSourceLabel(source: string): string {
    switch (source) {
        case 'api_trigger': return 'API';
        case 'ghl_trigger': return 'GHL';
        case 'hubspot_trigger': return 'HubSpot';
        default: return source;
    }
}
