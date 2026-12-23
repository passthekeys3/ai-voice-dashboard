import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceClient } from '@/lib/supabase/server';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { getPoolKey } from '@/lib/providers/retell-pool';
import { runPostProcessingPipeline, processCallAnalyzed, type ProcessedCall } from '@/lib/webhooks/post-process';
import { broadcastTranscriptUpdate } from '@/lib/realtime/broadcast';
import { waitUntil } from '@vercel/functions';
import type { WebhookAdapterOutput, AgentRecord } from './adapters/types';

/** Longer than any function may run, so an older unfinished event is never still in progress. */
const PROCESSING_WINDOW_MS = 5 * 60 * 1000;
const doneKey = (dedupKey: string) => `${dedupKey}:done`;

export async function handleWebhookEvent(output: WebhookAdapterOutput): Promise<NextResponse> {
    const { event, earlyReturn, verifySignature } = output;

    // Step 1: Check for early return
    if (earlyReturn) {
        return earlyReturn;
    }

    // Set only once the dedup row is ours and the call is not saved yet, so a failure
    // can remove it and let the provider's retry through.
    let releaseDedup: (() => Promise<void>) | undefined;
    let callSaved = false;
    let markDone: (() => Promise<void>) | undefined;

    try {
        // Step 2: Create supabase service client
        const supabase = await createServiceClient();

        // Step 3: Agent lookup
        const { data: agent, error: agentError } = await supabase
            .from('agents')
            .select('id, name, client_id, agency_id, webhook_url')
            .eq('external_id', event.externalAgentId)
            .eq('provider', event.provider)
            .single();

        // PGRST116 is "no matching row"; anything else is a failed lookup worth retrying
        if (agentError && agentError.code !== 'PGRST116') {
            throw new Error(`Agent lookup failed: ${agentError.code}`);
        }

        // Step 4: No agent found
        if (!agent) {
            console.warn(
                `[webhook] No agent found for external_id=${event.externalAgentId} provider=${event.provider}`
            );
            return NextResponse.json({ received: true });
        }

        const typedAgent = agent as AgentRecord;

        // Step 5: Resolve provider API keys
        const resolvedKeys = await resolveProviderApiKeys(
            supabase,
            typedAgent.agency_id,
            typedAgent.client_id
        );

        // Step 6: Get provider key
        const apiKey = getProviderKey(resolvedKeys, event.provider);

        // Step 7: No key — unauthorized
        if (!apiKey) {
            console.warn(
                `[webhook] No API key found for provider=${event.provider} agency=${typedAgent.agency_id}`
            );
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Step 8: Verify signature. Await even sync verifiers: an un-awaited async
        // verifier returns a Promise, which is truthy and would accept every request.
        const keySource = { ...resolvedKeys.source };
        if (!(await verifySignature(apiKey))) {
            // The agent may be in the workspace we gave the agency although its client has
            // a key of its own. Those minutes are on our account, so they must be billed.
            const poolKey = event.provider === 'retell' ? await getPoolKey(typedAgent.agency_id) : null;
            if (!poolKey || poolKey === apiKey || !(await verifySignature(poolKey))) {
                console.warn(
                    `[webhook] Signature verification failed for provider=${event.provider} call=${event.externalCallId}`
                );
                return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
            }
            keySource.retell = 'platform';
        }

        // Step 9: Deduplication
        if (!event.skipDedup) {
            const { error: dedupError } = await supabase
                .from('webhook_events')
                .insert({ event_id: event.dedupKey });

            if (dedupError?.code === '23505') {
                // The first delivery may still fail. Accepting this one now would tell the
                // provider to stop retrying, so ask it to come back instead.
                if (await isStillProcessing(supabase, event.dedupKey)) {
                    return NextResponse.json(
                        { error: 'Already processing' },
                        { status: 503, headers: { 'Retry-After': '10' } },
                    );
                }
                return NextResponse.json({ received: true });
            }
            if (dedupError) {
                throw new Error(`Dedup insert failed: ${dedupError.code}`);
            }

            releaseDedup = async () => {
                const { error } = await supabase
                    .from('webhook_events')
                    .delete()
                    .eq('event_id', event.dedupKey);
                if (error) {
                    console.error(`[webhook] Could not release ${event.dedupKey}, a retry will be skipped:`, error.code);
                }
            };
            markDone = async () => {
                const { error } = await supabase
                    .from('webhook_events')
                    .insert({ event_id: doneKey(event.dedupKey) });
                // Harmless: repeats are only turned away until the window passes
                if (error) console.error(`[webhook] Could not mark ${event.dedupKey} done:`, error.code);
            };
        }

        // Step 10: Custom handler
        if (event.customHandler) {
            const response = await event.customHandler(supabase, typedAgent);
            if (response.status >= 500) await releaseDedup?.();
            else await markDone?.();
            return response;
        }

        // Step 11: Ignored events
        if (event.eventType === 'ignored') {
            await markDone?.();
            return NextResponse.json({ received: true });
        }

        // Step 12: Build upsert object and upsert into calls
        const callRecord: Record<string, unknown> = {
            external_id: event.externalCallId,
            agent_id: typedAgent.id,
            client_id: typedAgent.client_id,
            provider: event.provider,
            status: event.status,
            direction: event.direction,
            duration_seconds: event.durationSeconds,
            cost_cents: event.costCents,
            from_number: event.fromNumber,
            to_number: event.toNumber,
            started_at: event.startedAt,
            ended_at: event.endedAt,
            transcript: event.transcript,
            audio_url: event.recordingUrl,
            summary: event.summary,
            sentiment: event.sentiment,
            call_score: event.callScore,
            metadata: event.metadata,
            experiment_id: event.experimentId,
            variant_id: event.variantId,
            lead_timezone: event.leadTimezone,
        };

        // Merge into stored metadata so keys written by other events (extracted, transfers)
        // survive a replayed or late call_ended/call_started.
        if (event.metadata) {
            callRecord.metadata = await mergeCallMetadata(supabase, event.externalCallId, event.metadata);
        }

        // Remove undefined values to avoid overwriting existing data with null
        const cleanRecord = Object.fromEntries(
            Object.entries(callRecord).filter(([, v]) => v !== undefined)
        );

        const { error: upsertError } = await supabase
            .from('calls')
            .upsert(cleanRecord, { onConflict: 'external_id' });
        if (upsertError) {
            throw new Error(`Call upsert failed: ${upsertError.code}`);
        }
        callSaved = true;
        await markDone?.();

        // Broadcast transcript for live transcript UI (Bland, ElevenLabs fire only on completion)
        if (event.transcript) {
            waitUntil(
                broadcastTranscriptUpdate({
                    callId: event.externalCallId,
                    transcript: event.transcript,
                }).catch(err => console.error('Failed to broadcast transcript:', err instanceof Error ? err.message : 'Unknown'))
            );
        }

        // Step 13: Build ProcessedCall and run post-processing pipeline
        const processedCall: ProcessedCall = {
            callId: event.externalCallId,
            agentId: typedAgent.id,
            agentName: typedAgent.name,
            agencyId: typedAgent.agency_id,
            clientId: typedAgent.client_id,
            provider: event.provider,
            isCallStarted: event.eventType === 'call_started',
            isCallEnded: event.status === 'completed' || event.status === 'failed',
            status: event.status || 'queued',
            direction: (event.direction || 'outbound') as 'inbound' | 'outbound',
            durationSeconds: event.durationSeconds || 0,
            costCents: event.costCents || 0,
            fromNumber: event.fromNumber,
            toNumber: event.toNumber,
            startedAt: event.startedAt || new Date().toISOString(),
            endedAt: event.endedAt,
            transcript: event.transcript,
            recordingUrl: event.recordingUrl,
            summary: event.summary,
            sentiment: event.sentiment,
            metadata: event.metadata,
            isVoicemail: event.isVoicemail,
            agentWebhookUrl: typedAgent.webhook_url || undefined,
            resolvedKeySource: keySource as Record<string, string>,
        };

        await runPostProcessingPipeline(supabase, processedCall);

        // Providers that deliver analysis with the end-of-call event (Vapi, ElevenLabs):
        // run "After call analysis" workflows now that the row (with extracted) is saved.
        // The dedup insert above guarantees this runs once per call.
        if (event.runCallAnalyzed) {
            waitUntil(processCallAnalyzed(supabase, typedAgent, event.externalCallId));
        }

        // Step 14: Return success
        return NextResponse.json({ received: true });
    } catch (error) {
        // Step 15: Catch-all error handler
        console.error('[webhook] Unhandled error in webhook handler:', error);
        // A retry after the save would repeat texts, CRM writes and billing
        if (callSaved) return NextResponse.json({ received: true });
        try {
            await releaseDedup?.();
        } catch (releaseError) {
            console.error(`[webhook] Could not release ${event.dedupKey}:`, releaseError);
        }
        return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
    }
}

/** Whether the delivery that claimed this event has yet to finish. */
async function isStillProcessing(supabase: SupabaseClient, dedupKey: string): Promise<boolean> {
    const { data, error } = await supabase
        .from('webhook_events')
        .select('event_id, created_at')
        .in('event_id', [dedupKey, doneKey(dedupKey)]);
    if (error) throw new Error(`Dedup lookup failed: ${error.code}`);

    const rows = (data ?? []) as { event_id: string; created_at: string }[];
    if (rows.some((row) => row.event_id === doneKey(dedupKey))) return false;
    // No claim left means the first delivery just failed and let go: a retry will be processed
    const claim = rows.find((row) => row.event_id === dedupKey);
    return !claim || Date.now() - new Date(claim.created_at).getTime() < PROCESSING_WINDOW_MS;
}

/** Keys owned by other webhook events; the stored value always wins over an incoming one. */
const PRESERVED_METADATA_KEYS = ['extracted', 'transfers', 'last_transfer_status'] as const;

/**
 * Merge incoming call metadata over what is already stored, never letting the
 * incoming payload clobber the keys in PRESERVED_METADATA_KEYS.
 */
export async function mergeCallMetadata(
    supabase: SupabaseClient,
    externalId: string,
    incoming: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const { data, error } = await supabase
        .from('calls')
        .select('metadata')
        .eq('external_id', externalId)
        .maybeSingle();
    // Carrying on would overwrite the stored keys with nothing
    if (error) throw new Error(`Call metadata lookup failed: ${error.code}`);
    const existing = (data?.metadata as Record<string, unknown> | null) || {};
    const merged = { ...existing, ...incoming };
    for (const key of PRESERVED_METADATA_KEYS) {
        // A fresh non-empty `extracted` from the incoming event (Vapi/ElevenLabs end-of-call) wins.
        const inc = incoming.extracted;
        if (key === 'extracted' && inc && typeof inc === 'object' && !Array.isArray(inc) && Object.keys(inc).length > 0) continue;
        if (key in existing) merged[key] = existing[key];
    }
    return merged;
}
