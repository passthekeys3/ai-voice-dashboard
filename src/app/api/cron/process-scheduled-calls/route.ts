import { blandKnowledgeBaseTools } from '@/lib/providers/bland-kb';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProvider } from '@/types';
import { createServiceClient } from '@/lib/supabase/server';
import { initiateCall, type CallInitiationParams } from '@/lib/calls/initiate';
import { nextAllowedCallTime } from '@/lib/timezone/calling-window';
import { BATCH_INTERVAL_MINUTES } from '@/lib/campaigns/contacts';
import { applyExperiment } from '@/lib/experiments/apply';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { isSubscriptionActive } from '@/lib/billing/tiers';
import { resolveFromNumber } from '@/lib/calls/from-number';
import { isOnDoNotCallList, DNC_BLOCKED_MESSAGE } from '@/lib/dnc/list';

/** Campaign contact variables are stored as metadata.variables: string values only. */
function toDynamicVariables(value: unknown): Record<string, string> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Put a campaign call that has to wait behind the calls already waiting for the same opening, so
 * they go out at the campaign's pace instead of all at once.
 */
async function keepCampaignPace(
    supabase: SupabaseClient,
    call: { campaign_id?: string | null; campaign?: { calls_per_batch: number } | null },
    opensAt: Date,
): Promise<Date> {
    if (!call.campaign_id || !call.campaign) return opensAt;
    const { count } = await supabase
        .from('scheduled_calls')
        .select('id', { count: 'exact', head: true })
        .eq('campaign_id', call.campaign_id)
        .eq('status', 'pending')
        .gte('scheduled_at', opensAt.toISOString());
    const batch = Math.floor((count ?? 0) / Math.max(call.campaign.calls_per_batch, 1));
    return new Date(opensAt.getTime() + batch * BATCH_INTERVAL_MINUTES * 60_000);
}

// Called every 5 minutes by Supabase pg_cron (migration 050), plus a daily
// Vercel Cron safety net (Hobby plan allows at most daily crons).

/** Calls this far past their scheduled time are marked missed instead of dialed */
const MAX_LATENESS_MS = 36 * 60 * 60 * 1000;

// POST /api/cron/process-scheduled-calls
export async function POST(request: NextRequest) {
    try {
        // Verify cron secret (for security) - FAIL SECURE: require secret to be configured
        const authHeader = request.headers.get('authorization');
        const cronSecret = process.env.CRON_SECRET;

        if (!cronSecret) {
            console.error('CRON_SECRET not configured - rejecting cron request for security');
            return NextResponse.json({ error: 'Service not configured' }, { status: 503 });
        }

        const expected = `Bearer ${cronSecret}`;
        if (!authHeader || authHeader.length !== expected.length ||
            !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected))) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const supabase = createServiceClient();
        const now = new Date().toISOString();

        // Find all pending calls that are due
        const { data: dueCalls, error: fetchError } = await supabase
            .from('scheduled_calls')
            .select('*, campaign:call_campaigns(calls_per_batch), agent:agents(external_id, provider, agency_id, client_id, config, agencies(calling_window, subscription_status, subscription_price_id, beta_ends_at))')
            .eq('status', 'pending')
            .lte('scheduled_at', now)
            .order('scheduled_at', { ascending: true })
            .limit(50); // Process up to 50 at a time (fits within Vercel Pro 60s timeout)

        if (fetchError) {
            console.error('Error fetching due calls:', fetchError.code);
            return NextResponse.json({ error: 'Failed to fetch scheduled calls' }, { status: 500 });
        }

        if (!dueCalls || dueCalls.length === 0) {
            return NextResponse.json({ processed: 0, message: 'No calls due' });
        }

        const results: { id: string; status: string; error?: string }[] = [];

        for (const call of dueCalls) {
            // Use optimistic locking to prevent race conditions
            // Only update if status is still 'pending' (atomic check-and-update)
            const { data: lockedCall, error: lockError } = await supabase
                .from('scheduled_calls')
                .update({
                    status: 'in_progress',
                    updated_at: new Date().toISOString()
                })
                .eq('id', call.id)
                .eq('status', 'pending')  // Only if still pending (optimistic lock)
                .select()
                .single();

            // If no row was updated, another process grabbed it - skip
            if (lockError || !lockedCall) {
                console.info(`Scheduled call ${call.id} already being processed by another worker`);
                continue;
            }

            try {
                // Don't dial calls long past their time (e.g. a backlog from a scheduler outage):
                // calling someone a day or more after the appointment/follow-up was due does more
                // harm than skipping it. The window still covers the daily Vercel safety-net run.
                const lateByMs = Date.now() - new Date(call.scheduled_at).getTime();
                if (lateByMs > MAX_LATENESS_MS) {
                    const reason = `Missed: not run within ${MAX_LATENESS_MS / 3_600_000} hours of its scheduled time`;
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'failed',
                            error_message: reason,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);
                    results.push({ id: call.id, status: 'failed', error: reason });
                    console.warn(`Scheduled call ${call.id} skipped: ${Math.round(lateByMs / 3_600_000)}h late`);
                    continue;
                }

                // Check calling hours again right before dialing: they may have changed since, or
                // the call may be running late
                const opensAt = nextAllowedCallTime(call.agent?.agencies?.calling_window, call.lead_timezone);
                if (opensAt) {
                    const nextTime = await keepCampaignPace(supabase, call, opensAt);
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'pending',
                            scheduled_at: nextTime.toISOString(),
                            timezone_delayed: true,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);

                    results.push({ id: call.id, status: 'rescheduled' });
                    console.info(`Scheduled call ${call.id} moved to ${nextTime.toISOString()} (outside calling hours in ${call.lead_timezone})`);
                    continue;
                }

                // Verify agency has active subscription before making calls
                const agencyData = call.agent?.agencies;
                const subError = isSubscriptionActive(
                    agencyData?.subscription_status,
                    agencyData?.subscription_price_id,
                    agencyData?.beta_ends_at,
                );
                if (subError) {
                    // Fail permanently — don't retry, subscription won't fix itself between retries
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'failed',
                            error_message: subError,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);
                    results.push({ id: call.id, status: 'failed', error: subError });
                    console.warn(`Scheduled call ${call.id} blocked: ${subError}`);
                    continue;
                }

                // Determine provider and API key (resolves client → agency fallback)
                const provider = call.agent?.provider || 'retell';
                const externalAgentId = call.agent?.external_id;
                const agencyId = call.agent?.agency_id;
                const clientId = call.agent?.client_id;

                if (!agencyId) {
                    throw new Error('Missing agency_id on agent');
                }

                const resolvedKeys = await resolveProviderApiKeys(supabase, agencyId, clientId);
                const providerApiKey = getProviderKey(resolvedKeys, provider as VoiceProvider);

                if (!providerApiKey || !externalAgentId) {
                    throw new Error(`Missing ${provider} API key or agent external ID`);
                }

                // Log if call is significantly delayed
                const scheduledTime = new Date(call.scheduled_at).getTime();
                const actualTime = Date.now();
                const delayMinutes = (actualTime - scheduledTime) / (1000 * 60);
                if (delayMinutes > 5) {
                    console.warn(`Scheduled call ${call.id} is ${delayMinutes.toFixed(1)} minutes late`);
                }

                // Caller ID: Retell and Vapi reject outbound calls without one
                const fromNumber = await resolveFromNumber(supabase, {
                    agencyId,
                    agentId: call.agent_id,
                    provider: provider as VoiceProvider,
                    fromNumberId: call.from_number_id,
                });
                if (!fromNumber && (provider === 'retell' || provider === 'vapi')) {
                    throw new Error('No outbound phone number: assign a number to this agent for outbound calls');
                }

                // Do-not-call list: checked right before dialing, against the agency that owns
                // this call. If the lookup throws we do NOT dial: the catch below retries it.
                if (await isOnDoNotCallList(supabase, call.agency_id, call.to_number)) {
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'cancelled',
                            error_message: DNC_BLOCKED_MESSAGE,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);
                    results.push({ id: call.id, status: 'cancelled', error: DNC_BLOCKED_MESSAGE });
                    console.warn(`Scheduled call ${call.id} cancelled: number is on the do-not-call list`);
                    continue;
                }

                // Initiate call via provider-agnostic module
                // Resolve A/B experiment before initiating
                let callInitParams: CallInitiationParams = {
                    provider: provider as VoiceProvider,
                    providerApiKey,
                    externalAgentId,
                    toNumber: call.to_number,
                    fromNumber,
                    dynamicVariables: toDynamicVariables(call.metadata?.variables),
                    knowledgeBaseTools: provider === 'bland' ? blandKnowledgeBaseTools(call.agent?.config) : undefined,
                    metadata: {
                        scheduled_call_id: call.id,
                        contact_name: call.contact_name,
                        notes: call.notes,
                        lead_timezone: call.lead_timezone,
                        ...(call.metadata || {}),
                    },
                };

                const experimentResult = await applyExperiment({
                    agentId: call.agent_id,
                    agencyId: call.agency_id,
                    callParams: callInitParams,
                });
                callInitParams = experimentResult.callParams;

                const callResult = await initiateCall(callInitParams);

                if (!callResult.success) {
                    throw new Error(callResult.error || 'Call initiation failed');
                }

                // Mark as completed (call initiated)
                await supabase
                    .from('scheduled_calls')
                    .update({
                        status: 'completed',
                        external_call_id: callResult.callId,
                        completed_at: new Date().toISOString(),
                        updated_at: new Date().toISOString(),
                    })
                    .eq('id', call.id);

                results.push({ id: call.id, status: 'completed' });
                console.info(`Scheduled call ${call.id} initiated via ${provider}, call ID: ${callResult.callId}`);

            } catch (err) {
                const errorMessage = err instanceof Error ? err.message : 'Unknown error';

                // Check retry count
                const newRetryCount = (call.retry_count || 0) + 1;
                const maxRetries = call.max_retries || 2;

                if (newRetryCount >= maxRetries) {
                    // Mark as failed
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'failed',
                            error_message: errorMessage,
                            retry_count: newRetryCount,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);

                    results.push({ id: call.id, status: 'failed', error: errorMessage });
                    console.error(`Scheduled call ${call.id} failed permanently: ${errorMessage}`);
                } else {
                    // Reset to pending for retry
                    await supabase
                        .from('scheduled_calls')
                        .update({
                            status: 'pending',
                            error_message: errorMessage,
                            retry_count: newRetryCount,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('id', call.id);

                    results.push({ id: call.id, status: 'retry', error: errorMessage });
                    console.warn(`Scheduled call ${call.id} will retry (${newRetryCount}/${maxRetries}): ${errorMessage}`);
                }
            }
        }

        return NextResponse.json({
            processed: results.length,
            results,
        });
    } catch (error) {
        console.error('Error processing scheduled calls:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// Vercel Cron invokes paths with GET (sending Authorization: Bearer $CRON_SECRET);
// POST stays for manual runs and the Supabase pg_cron scheduler.
export const GET = POST;
