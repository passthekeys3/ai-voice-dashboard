/**
 * Shared webhook post-processing pipeline.
 *
 * Called by all 3 provider webhook handlers (Retell, Vapi, Bland) after
 * they parse, verify, dedup, and upsert the call record. This module
 * handles the provider-agnostic work: AI analysis, realtime broadcast,
 * webhook forwarding, billing, CRM integration, and workflow execution.
 *
 * Each function is fire-and-forget (wrapped in waitUntil by the caller)
 * so the webhook response is not delayed.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { broadcastCallUpdate, broadcastTranscriptUpdate } from '@/lib/realtime/broadcast';
import { forwardToWebhook } from '@/lib/webhooks/forward';
import { accumulateUsage, UsageAccumulationError } from '@/lib/billing/usage';
import { analyzeCallTranscript, shouldAnalyzeCall } from '@/lib/analysis/call-analyzer';
import { resolveIntegrations, createTokenRefreshCallback } from '@/lib/integrations/resolve';
import { executeWorkflows } from '@/lib/workflows/executor';
import { getExtractedFromMetadata } from '@/lib/workflows/extracted';
import { detectOptOut } from '@/lib/dnc/detect';
import { addToDoNotCallList } from '@/lib/dnc/list';
import { normalizePhoneToE164 } from '@/lib/validation/phone';
import { waitUntil } from '@vercel/functions';
import type { Workflow, VoiceProvider } from '@/types';

// ── Normalized call interface ────────────────────────────
// All 4 providers map their payloads into this shape before calling the pipeline.

export interface ProcessedCall {
    callId: string;
    agentId: string;
    agentName: string;
    agencyId: string;
    clientId: string | null;
    provider: VoiceProvider;
    status: string;
    direction: 'inbound' | 'outbound';
    durationSeconds: number;
    costCents: number;
    fromNumber?: string;
    toNumber?: string;
    startedAt: string;
    endedAt?: string;
    transcript?: string;
    recordingUrl?: string;
    summary?: string;
    sentiment?: string;
    metadata?: Record<string, unknown>;
    isCallStarted: boolean;
    isCallEnded: boolean;
    isVoicemail?: boolean;
    agentWebhookUrl?: string;
    resolvedKeySource: Record<string, string>;
}

// ── Main entry point ─────────────────────────────────────

/**
 * Run all post-processing steps after a call record has been upserted.
 * All steps are fire-and-forget via waitUntil — the webhook response
 * is returned immediately by the caller.
 */
export function runPostProcessingPipeline(
    supabase: SupabaseClient,
    call: ProcessedCall,
): void {
    // 1. AI analysis (gated behind client opt-in + call quality checks)
    if (call.isCallEnded && call.status === 'completed' && call.transcript && !call.isVoicemail) {
        waitUntil(runAIAnalysis(supabase, call));
    }

    // 2. Realtime broadcast to connected dashboard users
    waitUntil(broadcastUpdate(call));

    // 3. Forward to per-agent webhook (if configured)
    if (call.agentWebhookUrl && (call.isCallStarted || call.isCallEnded)) {
        waitUntil(forwardToAgentWebhook(supabase, call));
    }

    // 4. Per-minute billing for client
    if (call.isCallEnded && call.status === 'completed' && call.clientId && call.durationSeconds > 0) {
        waitUntil(accumulateClientBilling(supabase, call));
    }

    // 5. Platform metered billing (when using our API keys)
    const providerSource = call.resolvedKeySource[call.provider];
    if (call.isCallEnded && call.status === 'completed' && call.durationSeconds > 0 && providerSource === 'platform') {
        waitUntil(reportPlatformUsage(supabase, call));
    }

    // 6. Inbound call started: CRM contact upsert + inbound workflows
    if (call.isCallStarted && call.direction === 'inbound') {
        waitUntil(processInboundStarted(supabase, call));
    }

    // 7. Forward call_started to client/agency API webhook
    if (call.isCallStarted) {
        waitUntil(forwardToApiWebhook(supabase, call, 'started'));
    }

    // 8. Call ended: workflows + client/agency API webhook
    if (call.isCallEnded) {
        waitUntil(processCallEnded(supabase, call));
    }

    // 9. Do-not-call capture: runs for every agency and every call length (opt-out calls
    // are often short), independent of the AI-analysis opt-in
    if (call.isCallEnded && call.transcript && !call.isVoicemail) {
        waitUntil(captureDoNotCallRequest(supabase, call));
    }
}

// ── Do-not-call capture ──────────────────────────────────

/**
 * If the other person clearly asked not to be called, add their number to the agency's
 * do-not-call list. Never throws, and logs no phone numbers or transcript text.
 */
export async function captureDoNotCallRequest(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        // The other party: who we dialed (outbound) or who dialed us (inbound).
        // Web calls have no phone number, so there is nothing to add.
        const rawNumber = call.direction === 'inbound' ? call.fromNumber : call.toNumber;
        if (!rawNumber) return;
        const normalized = normalizePhoneToE164(rawNumber);
        if ('error' in normalized) return;

        const detection = detectOptOut(call.transcript);
        if (!detection.matched) return;

        const added = await addToDoNotCallList(supabase, call.agencyId, [{
            phone: normalized.phone,
            source: 'call_request',
            reason: detection.phrase,
            call_external_id: call.callId,
        }]);
        if (added > 0) {
            console.info(`Do-not-call: number added after a request on ${call.provider} call ${call.callId}`);
        }
    } catch (err) {
        console.error(`Do-not-call capture error (${call.provider}):`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── AI Analysis ──────────────────────────────────────────

async function runAIAnalysis(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        let aiEnabled = false;
        if (call.clientId) {
            const { data: clientRow } = await supabase
                .from('clients')
                .select('ai_call_analysis')
                .eq('id', call.clientId)
                .single();
            aiEnabled = !!clientRow?.ai_call_analysis;
        }

        if (!shouldAnalyzeCall(aiEnabled, call.durationSeconds, call.transcript!.length)) return;

        const analysis = await analyzeCallTranscript(call.transcript!, call.agentName);
        if (!analysis) return;

        const { data: currentCall } = await supabase
            .from('calls')
            .select('metadata')
            .eq('external_id', call.callId)
            .single();

        const { error } = await supabase
            .from('calls')
            .update({
                sentiment: analysis.sentiment,
                summary: analysis.summary,
                topics: analysis.topics,
                objections: analysis.objections,
                metadata: {
                    ...((currentCall?.metadata as Record<string, unknown>) || {}),
                    ai_analysis: {
                        sentiment_score: analysis.sentiment_score,
                        action_items: analysis.action_items,
                        call_outcome: analysis.call_outcome,
                        lead_score: analysis.lead_score,
                        analyzed_at: new Date().toISOString(),
                    },
                },
            })
            .eq('external_id', call.callId);

        if (error) {
            console.error(`Failed to update ${call.provider} call with AI analysis:`, error.code);
        }

        await supabase.rpc('increment_ai_analysis_count', { agency_id_input: call.agencyId });
    } catch (err) {
        console.error(`AI call analysis error (${call.provider}):`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Realtime Broadcast ───────────────────────────────────

async function broadcastUpdate(call: ProcessedCall): Promise<void> {
    try {
        const event = call.isCallStarted ? 'call:started'
            : call.isCallEnded ? 'call:ended'
            : 'call:updated';

        await broadcastCallUpdate({
            agencyId: call.agencyId,
            event,
            call: {
                call_id: call.callId,
                external_id: call.callId,
                agent_id: call.agentId,
                agent_name: call.agentName,
                status: call.status as 'queued' | 'in_progress' | 'completed' | 'failed',
                direction: call.direction,
                from_number: call.fromNumber,
                to_number: call.toNumber,
                started_at: call.startedAt,
                ended_at: call.endedAt,
                duration_seconds: call.durationSeconds,
                transcript: call.transcript,
                cost_cents: call.costCents,
                summary: call.summary,
                sentiment: call.sentiment,
            },
        });
    } catch (err) {
        console.error(`Failed to broadcast ${call.provider} call update:`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Per-Agent Webhook Forwarding ─────────────────────────

async function forwardToAgentWebhook(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    const eventName = call.isCallStarted ? 'call_started' : 'call_ended';
    const payload: Record<string, unknown> = {
        event: eventName,
        call_id: call.callId,
        agent_id: call.agentId,
        agent_name: call.agentName,
        status: call.status,
        direction: call.direction,
        duration_seconds: call.durationSeconds,
        cost_cents: call.costCents,
        from_number: call.fromNumber,
        to_number: call.toNumber,
        started_at: call.startedAt,
        ended_at: call.endedAt,
        metadata: call.metadata,
        provider: call.provider,
        ...(call.isCallEnded ? {
            transcript: call.transcript,
            recording_url: call.recordingUrl,
            summary: call.summary,
            sentiment: call.sentiment,
        } : {}),
    };

    await forwardToWebhook(supabase, {
        webhookUrl: call.agentWebhookUrl!,
        payload,
        agencyId: call.agencyId,
        callId: call.callId,
        event: eventName,
    });
}

// ── Client/Agency API Webhook Forwarding ─────────────────

async function forwardToApiWebhook(
    supabase: SupabaseClient,
    call: ProcessedCall,
    phase: 'started' | 'ended',
): Promise<void> {
    try {
        const { integrations } = await resolveIntegrations(supabase, call.agencyId, call.clientId);
        if (!integrations.api?.enabled || !integrations.api.webhook_url) return;

        const dirPrefix = call.direction === 'inbound' ? 'inbound_' : '';
        const eventName = `${dirPrefix}call_${phase}`;

        const payload: Record<string, unknown> = {
            event: eventName,
            call_id: call.callId,
            agent_id: call.agentId,
            agent_name: call.agentName,
            status: call.status,
            direction: call.direction,
            from_number: call.fromNumber,
            to_number: call.toNumber,
            started_at: call.startedAt,
            ended_at: call.endedAt,
            metadata: call.metadata,
            provider: call.provider,
            ...(phase === 'ended' ? {
                duration_seconds: call.durationSeconds,
                cost_cents: call.costCents,
                transcript: call.transcript,
                recording_url: call.recordingUrl,
                summary: call.summary,
                sentiment: call.sentiment,
            } : {}),
        };

        await forwardToWebhook(supabase, {
            webhookUrl: integrations.api.webhook_url,
            payload,
            signingSecret: integrations.api.webhook_signing_secret,
            agencyId: call.agencyId,
            callId: call.callId,
            event: eventName,
        });
    } catch (err) {
        console.error(`${call.provider} call_${phase} API webhook error:`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Billing retries ──────────────────────────────────────

const RETRY_DELAYS_MS = [500, 2000];

/** Run `fn` up to three times with a short backoff, stopping early if `canRetry` says no. */
async function withRetry<T>(fn: () => Promise<T>, canRetry: (err: unknown) => boolean = () => true): Promise<T> {
    for (let attempt = 0; ; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (attempt >= RETRY_DELAYS_MS.length || !canRetry(err)) throw err;
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        }
    }
}

/** The one log line to search for when minutes need billing by hand. No phone numbers or keys. */
function logUnbilled(what: string, call: ProcessedCall, err: unknown): void {
    console.error(
        `BILLING FAILED: ${what} for ${call.provider} call ${call.callId} ` +
        `(agency ${call.agencyId}, ${call.durationSeconds} seconds):`,
        err instanceof Error ? err.message : 'Unknown error'
    );
}

// ── Client Per-Minute Billing ────────────────────────────

async function accumulateClientBilling(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        const client = await withRetry(async () => {
            const { data, error } = await supabase
                .from('clients')
                .select('billing_type, billing_amount_cents')
                .eq('id', call.clientId)
                .single();
            // PGRST116 is "no such client"
            if (error && error.code !== 'PGRST116') throw new Error(`Client lookup failed (${error.code})`);
            return data;
        });

        if (client?.billing_type === 'per_minute' && client.billing_amount_cents != null) {
            const minutes = call.durationSeconds / 60;
            const billableCostCents = Math.ceil(minutes * (client.billing_amount_cents || 0));
            // The increment is not idempotent: only repeat it when it definitely did not apply
            await withRetry(
                () => accumulateUsage(supabase, {
                    clientId: call.clientId!,
                    durationSeconds: call.durationSeconds,
                    costCents: billableCostCents,
                }),
                err => err instanceof UsageAccumulationError && err.notApplied,
            );
        }
    } catch (err) {
        logUnbilled('client usage not recorded', call, err);
    }
}

// ── Platform Metered Billing (Stripe) ────────────────────

async function reportPlatformUsage(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        const agencyRow = await withRetry(async () => {
            const { data, error } = await supabase
                .from('agencies')
                .select('stripe_customer_id')
                .eq('id', call.agencyId)
                .single();
            if (error && error.code !== 'PGRST116') throw new Error(`Agency lookup failed (${error.code})`);
            return data;
        });

        if (agencyRow?.stripe_customer_id) {
            const { reportMeteredUsage } = await import('@/lib/billing/metered');
            const usage = {
                stripeCustomerId: agencyRow.stripe_customer_id as string,
                minutes: call.durationSeconds / 60,
                timestamp: Math.floor(new Date(call.endedAt || Date.now()).getTime() / 1000),
                // Same on every attempt, so Stripe counts the call once
                identifier: `${call.provider}_call_${call.callId}`,
            };
            await withRetry(async () => {
                try {
                    await reportMeteredUsage(usage);
                } catch (err) {
                    // An earlier attempt got through but its response was lost
                    if (err instanceof Error && /already exists with identifier/i.test(err.message)) return;
                    throw err;
                }
            });
        } else {
            console.error(
                `BILLING GAP: Agency ${call.agencyId} used platform keys for ${call.provider} call ${call.callId} ` +
                `(${Math.ceil(call.durationSeconds / 60)} min) but has no stripe_customer_id — call went unbilled`
            );
        }
    } catch (err) {
        logUnbilled('Stripe metered usage not reported', call, err);
    }
}

// ── Integration Config Resolution ────────────────────────
// Shared helper to resolve all CRM/calendar configs in one place.

interface ResolvedConfigs {
    ghl?: { apiKey: string; locationId: string };
    hubspot?: { accessToken: string };
    gcal?: { accessToken: string; calendarId: string };
    calendly?: { apiToken: string; userUri: string; defaultEventTypeUri?: string };
    slackWebhookUrl?: string;
}

export async function resolveAllIntegrationConfigs(
    supabase: SupabaseClient,
    call: ProcessedCall,
): Promise<ResolvedConfigs> {
    const { integrations, source: integrationSource } = await resolveIntegrations(
        supabase, call.agencyId, call.clientId,
    );
    const configs: ResolvedConfigs = {};

    // GHL
    const ghlInteg = integrations.ghl;
    if (ghlInteg?.enabled) {
        if (ghlInteg.auth_method === 'oauth' && ghlInteg.access_token) {
            const { getValidAccessToken } = await import('@/lib/integrations/ghl');
            const token = await getValidAccessToken(ghlInteg, createTokenRefreshCallback(
                supabase, call.agencyId, call.clientId, 'ghl', integrationSource.ghl ?? 'agency',
            ));
            if (token) configs.ghl = { apiKey: token, locationId: ghlInteg.location_id || '' };
        } else if (ghlInteg.api_key) {
            configs.ghl = { apiKey: ghlInteg.api_key, locationId: ghlInteg.location_id || '' };
        }
    }

    // HubSpot
    if (integrations.hubspot?.enabled && integrations.hubspot.access_token) {
        const { getValidAccessToken } = await import('@/lib/integrations/hubspot');
        const token = await getValidAccessToken(integrations.hubspot, createTokenRefreshCallback(
            supabase, call.agencyId, call.clientId, 'hubspot', integrationSource.hubspot ?? 'agency',
        ));
        if (token) configs.hubspot = { accessToken: token };
    }

    // Google Calendar
    if (integrations.google_calendar?.enabled && integrations.google_calendar.access_token) {
        const { getValidAccessToken } = await import('@/lib/integrations/gcal');
        const token = await getValidAccessToken(integrations.google_calendar, createTokenRefreshCallback(
            supabase, call.agencyId, call.clientId, 'google_calendar', integrationSource.google_calendar ?? 'agency',
        ));
        if (token) {
            configs.gcal = {
                accessToken: token,
                calendarId: integrations.google_calendar.default_calendar_id || 'primary',
            };
        }
    }

    // Calendly
    if (integrations.calendly?.enabled && integrations.calendly.api_token) {
        configs.calendly = {
            apiToken: integrations.calendly.api_token,
            userUri: integrations.calendly.user_uri || '',
            defaultEventTypeUri: integrations.calendly.default_event_type_uri,
        };
    }

    // Slack
    if (integrations.slack?.enabled && integrations.slack.webhook_url) {
        configs.slackWebhookUrl = integrations.slack.webhook_url;
    }

    return configs;
}

// ── Inbound Call Started Processing ──────────────────────

async function processInboundStarted(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        const configs = await resolveAllIntegrationConfigs(supabase, call);

        // Auto-create/lookup CRM contacts for inbound callers
        if (configs.ghl && call.fromNumber) {
            const { upsertContact } = await import('@/lib/integrations/ghl');
            await upsertContact(configs.ghl, call.fromNumber, {
                source: 'BuildVoiceAI Inbound Call',
                tags: ['inbound-call', 'ai-receptionist'],
            });
        }

        if (configs.hubspot && call.fromNumber) {
            const { upsertContact } = await import('@/lib/integrations/hubspot');
            await upsertContact(configs.hubspot, call.fromNumber, {
                source: 'BuildVoiceAI Inbound Call',
                tags: ['inbound-call', 'ai-receptionist'],
            });
        }

        // Execute inbound_call_started workflows
        const { data: workflows } = await supabase
            .from('workflows')
            .select('*')
            .eq('agency_id', call.agencyId)
            .eq('trigger', 'inbound_call_started')
            .eq('is_active', true)
            .or(`agent_id.is.null,agent_id.eq.${call.agentId}`);

        if (workflows && workflows.length > 0) {
            const callData = buildWorkflowCallData(call);
            if (configs.slackWebhookUrl) {
                callData.metadata = { ...(callData.metadata || {}), slack_webhook_url: configs.slackWebhookUrl };
            }

            const results = await executeWorkflows(
                workflows as Workflow[], callData,
                configs.ghl, configs.hubspot, configs.gcal, configs.calendly,
                { supabase, agencyId: call.agencyId },
            );
            for (const result of results) {
                if (result.actions_failed > 0) {
                    console.error(`${call.provider} inbound workflow "${result.workflow_name}" errors:`, result.errors);
                }
            }
        }
    } catch (err) {
        console.error(`${call.provider} inbound call_started processing error:`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Call Ended Processing ────────────────────────────────

async function processCallEnded(supabase: SupabaseClient, call: ProcessedCall): Promise<void> {
    try {
        const configs = await resolveAllIntegrationConfigs(supabase, call);

        // Forward to client/agency API webhook
        await forwardToApiWebhook(supabase, call, 'ended');

        // Auto-create/lookup CRM contacts for inbound callers (on end too)
        if (call.direction === 'inbound') {
            if (configs.ghl && call.fromNumber) {
                const { upsertContact } = await import('@/lib/integrations/ghl');
                await upsertContact(configs.ghl, call.fromNumber, {
                    source: 'BuildVoiceAI Inbound Call',
                    tags: ['inbound-call', 'ai-receptionist'],
                });
            }
            if (configs.hubspot && call.fromNumber) {
                const { upsertContact } = await import('@/lib/integrations/hubspot');
                await upsertContact(configs.hubspot, call.fromNumber, {
                    source: 'BuildVoiceAI Inbound Call',
                    tags: ['inbound-call', 'ai-receptionist'],
                });
            }
        }

        // Fetch matching workflows
        const triggers = ['call_ended'];
        if (call.direction === 'inbound') triggers.push('inbound_call_ended');

        const { data: workflows } = await supabase
            .from('workflows')
            .select('*')
            .eq('agency_id', call.agencyId)
            .in('trigger', triggers)
            .eq('is_active', true)
            .or(`agent_id.is.null,agent_id.eq.${call.agentId}`);

        if (workflows && workflows.length > 0) {
            const callData = buildWorkflowCallData(call);
            if (configs.slackWebhookUrl) {
                callData.metadata = { ...(callData.metadata || {}), slack_webhook_url: configs.slackWebhookUrl };
            }

            const results = await executeWorkflows(
                workflows as Workflow[], callData,
                configs.ghl, configs.hubspot, configs.gcal, configs.calendly,
                { supabase, agencyId: call.agencyId },
            );
            for (const result of results) {
                if (result.actions_failed > 0) {
                    console.error(`${call.provider} workflow "${result.workflow_name}" errors:`, result.errors);
                }
            }
        }
    } catch (err) {
        console.error(`${call.provider} workflow processing error:`, err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Call Analyzed Processing ─────────────────────────────

/**
 * Run `call_analyzed` workflows once a provider's post-call analysis has been
 * stored on the call row (so extracted fields are available to templates and
 * conditions). Never throws.
 */
export async function processCallAnalyzed(
    supabase: SupabaseClient,
    agent: { id: string; name: string; agency_id: string; client_id: string | null },
    externalCallId: string,
): Promise<void> {
    try {
        const { data: row } = await supabase
            .from('calls')
            .select('external_id, provider, status, direction, duration_seconds, cost_cents, from_number, to_number, started_at, ended_at, transcript, audio_url, summary, sentiment, metadata')
            .eq('external_id', externalCallId)
            .maybeSingle();

        if (!row) {
            console.warn(`call_analyzed: no call row for ${externalCallId}, skipping workflows`);
            return;
        }

        const { data: workflows } = await supabase
            .from('workflows')
            .select('*')
            .eq('agency_id', agent.agency_id)
            .eq('trigger', 'call_analyzed')
            .eq('is_active', true)
            .or(`agent_id.is.null,agent_id.eq.${agent.id}`);

        if (!workflows || workflows.length === 0) return;

        const call: ProcessedCall = {
            callId: row.external_id,
            agentId: agent.id,
            agentName: agent.name,
            agencyId: agent.agency_id,
            clientId: agent.client_id,
            provider: row.provider as VoiceProvider,
            status: row.status,
            direction: (row.direction || 'outbound') as 'inbound' | 'outbound',
            durationSeconds: row.duration_seconds || 0,
            costCents: row.cost_cents || 0,
            fromNumber: row.from_number || undefined,
            toNumber: row.to_number || undefined,
            startedAt: row.started_at,
            endedAt: row.ended_at || undefined,
            transcript: row.transcript || undefined,
            recordingUrl: row.audio_url || undefined,
            summary: row.summary || undefined,
            sentiment: row.sentiment || undefined,
            metadata: (row.metadata || {}) as Record<string, unknown>,
            isCallStarted: false,
            isCallEnded: true,
            resolvedKeySource: {},
        };

        const configs = await resolveAllIntegrationConfigs(supabase, call);
        const callData = buildWorkflowCallData(call);
        if (configs.slackWebhookUrl) {
            callData.metadata = { ...(callData.metadata || {}), slack_webhook_url: configs.slackWebhookUrl };
        }

        const results = await executeWorkflows(
            workflows as Workflow[], callData,
            configs.ghl, configs.hubspot, configs.gcal, configs.calendly,
            { supabase, agencyId: agent.agency_id },
        );
        for (const result of results) {
            if (result.actions_failed > 0) {
                console.error(`${call.provider} call_analyzed workflow "${result.workflow_name}" errors:`, result.errors);
            }
        }
    } catch (err) {
        console.error('call_analyzed workflow processing error:', err instanceof Error ? err.message : 'Unknown error');
    }
}

// ── Shared call data builder for workflow executor ───────

export function buildWorkflowCallData(call: ProcessedCall) {
    return {
        call_id: call.callId,
        agent_id: call.agentId,
        agent_name: call.agentName,
        status: call.status,
        direction: call.direction,
        duration_seconds: call.durationSeconds,
        cost_cents: call.costCents,
        from_number: call.fromNumber,
        to_number: call.toNumber,
        transcript: call.transcript,
        recording_url: call.recordingUrl,
        summary: call.summary,
        sentiment: call.sentiment,
        started_at: call.startedAt,
        ended_at: call.endedAt,
        metadata: (call.metadata || {}) as Record<string, unknown>,
        // Fields the provider extracted from the call (see handleCallAnalyzed); {} if none yet
        extracted: getExtractedFromMetadata(call.metadata),
    };
}

// Re-export for use by transcript handlers
export { broadcastTranscriptUpdate };
