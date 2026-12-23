/**
 * Vapi Webhook Adapter
 *
 * Parses raw Vapi webhook payloads into NormalizedWebhookEvent.
 * Handles 3 event types: end-of-call-report, status-update (in-progress only),
 * and transcript (per-utterance live updates).
 */

import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { broadcastTranscriptUpdate } from '@/lib/realtime/broadcast';
import { inferBasicSentiment } from '@/lib/scoring/call-score';
import { waitUntil } from '@vercel/functions';
import { MAX_TRANSCRIPT_LENGTH } from '@/lib/constants/config';
import crypto from 'crypto';
import { sanitizeExtractedData } from '@/lib/workflows/extracted';
import {
    computeCallScore,
    computeLeadTimezone,
    truncateTranscript,
    extractExperiment,
    clampCostCents,
} from '../normalize';
import type { NormalizedWebhookEvent, WebhookAdapterOutput, AgentRecord } from './types';

// ── Payload Types ────────────────────────────────────────

interface VapiAnalysis {
    summary?: string;
    structuredData?: unknown;
    successEvaluation?: string;
}

interface VapiWebhookPayload {
    message: {
        type: 'status-update' | 'end-of-call-report' | 'transcript' | 'hang' | 'function-call';
        call?: {
            id: string;
            assistantId: string;
            type: string;
            status: string;
            startedAt?: string;
            endedAt?: string;
            transcript?: string;
            recordingUrl?: string;
            summary?: string;
            cost?: number;
            costBreakdown?: {
                transport?: number;
                stt?: number;
                llm?: number;
                tts?: number;
                vapi?: number;
                total: number;
            };
            customer?: { number?: string };
            phoneNumber?: { number?: string };
            metadata?: Record<string, unknown>;
            monitor?: { controlUrl?: string; listenUrl?: string };
            analysis?: VapiAnalysis;
        };
        endedReason?: string;
        /** Docs: https://docs.vapi.ai/server-url/end-of-call-report (legacy analysisPlan results) */
        analysis?: VapiAnalysis;
        role?: 'user' | 'assistant';
        transcriptType?: 'partial' | 'final';
        transcript?: string;
    };
}

// ── HMAC Signature Verification ─────────────────────────

function verifyHmac(body: string, signature: string | null, secret: string): boolean {
    if (!signature) return false;
    try {
        const hash = crypto.createHmac('sha256', secret).update(body).digest('hex');
        return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(hash));
    } catch {
        return false;
    }
}

// ── Status Mapping ──────────────────────────────────────

function mapVapiStatus(messageType: string, callStatus: string, endedReason?: string): string {
    if (messageType === 'status-update' && callStatus === 'in-progress') return 'in_progress';
    if (callStatus === 'in-progress') return 'in_progress';
    if (callStatus === 'queued' || callStatus === 'ringing') return 'queued';
    if (callStatus === 'failed' || endedReason === 'error') return 'failed';
    return 'completed';
}

// ── Sentiment Derivation ────────────────────────────────

function deriveVapiSentiment(
    call: NonNullable<VapiWebhookPayload['message']['call']>,
    status: string,
    analysis?: VapiAnalysis,
): string | undefined {
    if (status !== 'completed') return undefined;

    const successEval = analysis?.successEvaluation?.toLowerCase();
    if (successEval === 'success' || successEval === 'true') return 'positive';
    if (successEval === 'failure' || successEval === 'false') return 'negative';
    return (call.transcript ? inferBasicSentiment(call.transcript) : 'neutral') || 'neutral';
}

// ── Adapter ─────────────────────────────────────────────

export function parseVapiWebhook(rawBody: string, headers: Headers): WebhookAdapterOutput {
    let payload: VapiWebhookPayload;
    try {
        payload = JSON.parse(rawBody);
    } catch {
        console.error('[VAPI ADAPTER] Invalid JSON payload:', rawBody.slice(0, 500));
        return {
            event: {} as NormalizedWebhookEvent,
            earlyReturn: NextResponse.json({ received: true }),
            verifySignature: () => false,
        };
    }

    const signatureHeader = headers.get('x-vapi-signature');
    const verifySignature = (apiKey: string) => verifyHmac(rawBody, signatureHeader, apiKey);

    // Anything that isn't a Vapi envelope ({ message: { type } }) is ignored, not a 500
    if (!payload || typeof payload !== 'object' || !payload.message || typeof payload.message !== 'object') {
        return {
            event: {} as NormalizedWebhookEvent,
            earlyReturn: NextResponse.json({ received: true }),
            verifySignature,
        };
    }

    const messageType = payload.message.type;

    // Only process events we care about
    if (messageType !== 'end-of-call-report' && messageType !== 'status-update' && messageType !== 'transcript') {
        return {
            event: {} as NormalizedWebhookEvent,
            earlyReturn: NextResponse.json({ received: true }),
            verifySignature,
        };
    }

    if (!payload.message.call) {
        return {
            event: {} as NormalizedWebhookEvent,
            earlyReturn: NextResponse.json({ received: true }),
            verifySignature,
        };
    }

    const call = payload.message.call;

    // For status-update, only process 'in-progress' (call started)
    if (messageType === 'status-update' && call.status !== 'in-progress') {
        return {
            event: {} as NormalizedWebhookEvent,
            earlyReturn: NextResponse.json({ received: true }),
            verifySignature,
        };
    }

    const dedupKey = `vapi:${call.id}:${messageType}`;

    // ── Transcript Event ─────────────────────────────────
    if (messageType === 'transcript') {
        return {
            event: {
                externalCallId: call.id,
                externalAgentId: call.assistantId,
                provider: 'vapi',
                eventType: 'ignored',
                dedupKey,
                skipDedup: true,
                customHandler: async (supabase, agent) => {
                    return handleTranscriptEvent(supabase, payload, call, agent);
                },
            },
            verifySignature,
        };
    }

    // ── Status Update / End of Call Report ────────────────
    const direction: 'inbound' | 'outbound' = call.type === 'inboundPhoneCall' ? 'inbound' : 'outbound';
    const startedAt = call.startedAt || new Date().toISOString();
    const durationSeconds = startedAt && call.endedAt
        ? Math.round((new Date(call.endedAt).getTime() - new Date(startedAt).getTime()) / 1000)
        : 0;

    const status = mapVapiStatus(messageType, call.status, payload.message.endedReason);
    const costCents = clampCostCents(call.cost);
    // Analysis sits at message.analysis; fall back to call.analysis for older payloads
    const rawAnalysis = payload.message.analysis ?? call.analysis;
    const analysis = rawAnalysis && typeof rawAnalysis === 'object' ? rawAnalysis : undefined;
    const sentiment = deriveVapiSentiment(call, status, analysis);
    const callScore = computeCallScore(sentiment, durationSeconds, status);
    const transcript = truncateTranscript(call.transcript);

    const fromNumber = direction === 'inbound' ? call.customer?.number : call.phoneNumber?.number;
    const toNumber = direction === 'inbound' ? call.phoneNumber?.number : call.customer?.number;
    const leadTimezone = computeLeadTimezone(direction, fromNumber, toNumber);
    const { experimentId, variantId } = extractExperiment(call.metadata);

    const extracted = sanitizeExtractedData(analysis?.structuredData);
    const hasAnalysis = !!analysis && Object.keys(analysis).length > 0;

    const eventType = messageType === 'status-update' && status === 'in_progress'
        ? 'call_started' as const
        : 'call_ended' as const;

    const event: NormalizedWebhookEvent = {
        externalCallId: call.id,
        externalAgentId: call.assistantId,
        provider: 'vapi',
        eventType,
        dedupKey,
        status,
        direction,
        durationSeconds,
        costCents,
        fromNumber,
        toNumber,
        startedAt,
        endedAt: call.endedAt,
        transcript,
        recordingUrl: call.recordingUrl,
        summary: analysis?.summary || call.summary,
        sentiment,
        callScore,
        metadata: {
            ...Object.fromEntries(Object.entries(call.metadata || {}).filter(([k]) => k !== 'extracted')),
            ...(call.monitor?.controlUrl ? { vapi_control_url: call.monitor.controlUrl } : {}),
            ...(call.monitor?.listenUrl ? { vapi_listen_url: call.monitor.listenUrl } : {}),
            ...(call.costBreakdown ? { cost_breakdown: call.costBreakdown } : {}),
            ...(analysis?.successEvaluation ? { vapi_success_evaluation: analysis.successEvaluation } : {}),
            ...(Object.keys(extracted).length > 0 ? { extracted } : {}),
        },
        experimentId,
        variantId,
        leadTimezone,
        runCallAnalyzed: messageType === 'end-of-call-report' && hasAnalysis,
    };

    return { event, verifySignature };
}

// ── Custom Handler: Transcript Event ────────────────────

async function handleTranscriptEvent(
    supabase: ReturnType<typeof createServiceClient>,
    payload: VapiWebhookPayload,
    call: NonNullable<VapiWebhookPayload['message']['call']>,
    agent: AgentRecord,
): Promise<NextResponse> {
    // Only process final transcripts (skip partials to avoid duplicates)
    if (payload.message.transcriptType !== 'final') {
        return NextResponse.json({ received: true });
    }

    const role = payload.message.role;
    const text = payload.message.transcript;
    if (!role || !text) {
        return NextResponse.json({ received: true });
    }

    const speaker = role === 'assistant' ? 'Agent' : 'User';
    const newLine = `${speaker}: ${text}`;

    // Atomically append via Postgres function (avoids race conditions)
    const appendLine = async () => await supabase
        .rpc('append_transcript_line', {
            p_external_id: call.id,
            p_new_line: newLine,
            p_max_length: MAX_TRANSCRIPT_LENGTH,
        }) as { data: { transcript: string }[] | null; error: Error | null };

    const newRow = {
        agent_id: agent.id,
        client_id: agent.client_id,
        external_id: call.id,
        provider: 'vapi',
        status: 'in_progress',
        direction: call.type === 'inboundPhoneCall' ? 'inbound' : 'outbound',
        started_at: call.startedAt || new Date().toISOString(),
    };

    let { data: updatedCall, error: updateError } = await appendLine();
    let saveFailed = false;

    // Nothing was updated: this line arrived before the call was saved, so save the call with it
    if (!updateError && !updatedCall?.length) {
        const { data: inserted, error: insertError } = await supabase
            .from('calls')
            .upsert({ ...newRow, transcript: newLine }, { onConflict: 'external_id', ignoreDuplicates: true })
            .select('transcript');
        if (insertError) {
            saveFailed = true;
            console.error('Vapi transcript insert failed:', insertError.code);
        } else if (inserted?.length) {
            updatedCall = inserted;
        } else {
            // Another event saved the call in between
            ({ data: updatedCall, error: updateError } = await appendLine());
        }
    }

    // Fallback if the RPC is unavailable
    if (updateError) {
        try {
            const { data: existingCall, error: lookupError } = await supabase
                .from('calls')
                .select('transcript')
                .eq('external_id', call.id)
                .single();
            // Carrying on would replace the stored transcript with this one line
            if (lookupError && lookupError.code !== 'PGRST116') {
                throw new Error(`Transcript lookup failed: ${lookupError.code}`);
            }

            const merged = existingCall?.transcript
                ? `${existingCall.transcript}\n${newLine}`
                : newLine;

            const { error: upsertError } = await supabase
                .from('calls')
                .upsert({ ...newRow, transcript: merged.slice(0, MAX_TRANSCRIPT_LENGTH) }, { onConflict: 'external_id' });
            if (upsertError) throw new Error(`Transcript save failed: ${upsertError.code}`);
        } catch (fallbackErr) {
            saveFailed = true;
            console.error('Vapi transcript fallback failed:', fallbackErr instanceof Error ? fallbackErr.message : 'Unknown error');
        }
    }

    // Broadcast for live transcript UI
    waitUntil(
        broadcastTranscriptUpdate({
            callId: call.id,
            transcript: updatedCall?.[0]?.transcript || newLine,
        }).catch(err => console.error('Failed to broadcast Vapi transcript:', err instanceof Error ? err.message : 'Unknown error'))
    );

    if (saveFailed) return NextResponse.json({ error: 'Save failed' }, { status: 500 });
    return NextResponse.json({ received: true });
}
