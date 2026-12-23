import { createRetellWebCall, type RetellWebCallSession } from '@/lib/providers/retell';
import { blandKnowledgeBaseTools } from '@/lib/providers/bland-kb';
import { NextRequest, NextResponse } from 'next/server';
import type { VoiceProvider } from '@/types';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { isValidUuid } from '@/lib/validation';
import { decrypt } from '@/lib/crypto';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { transcriptChannelName } from '@/lib/realtime/transcript-channel';
import { isOnDoNotCallList, DNC_BLOCKED_MESSAGE, DNC_LOOKUP_FAILED_MESSAGE } from '@/lib/dnc/list';
import { PROVIDER_API_TIMEOUT } from '@/lib/constants/config';

const WEBCALL_RATE_LIMIT = { windowMs: 60_000, maxRequests: 5 };

interface RouteParams {
    params: Promise<{ id: string }>;
}

// POST /api/agents/[id]/webcall - Create a web call for testing
export async function POST(request: NextRequest, { params }: RouteParams) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const rl = await checkSharedRateLimit(`webcall:${user.id}`, WEBCALL_RATE_LIMIT);
        if (!rl.allowed) {
            return NextResponse.json(
                { error: 'Too many test calls. Please wait a minute before trying again.' },
                { status: 429, headers: { 'Retry-After': String(Math.ceil((rl.resetTime - Date.now()) / 1000)) } }
            );
        }

        const { id: agentId } = await params;
        if (!isValidUuid(agentId)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }
        const supabase = createServiceClient();

        // Get agent details
        const { data: agent, error: agentError } = await supabase
            .from('agents')
            .select('external_id, provider, agency_id, client_id, config')
            .eq('id', agentId)
            .eq('agency_id', user.agency.id)
            .single();

        if (agentError || !agent) {
            return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
        }

        // Resolve API keys (client-level override when applicable)
        const resolvedKeys = await resolveProviderApiKeys(supabase, user.agency.id, agent.client_id);
        const providerKey = getProviderKey(resolvedKeys, agent.provider as VoiceProvider);

        if (agent.provider === 'retell') {
            if (!providerKey) {
                return NextResponse.json({ error: 'No Retell API key configured' }, { status: 400 });
            }

            // Create web call with Retell API (v3; v2 was shut down Dec 3, 2026)
            let webCall: RetellWebCallSession;
            try {
                webCall = await createRetellWebCall(providerKey, agent.external_id);
            } catch (err) {
                console.error('Retell web call error:', err instanceof Error ? err.message : 'Unknown error');
                return NextResponse.json({ error: 'Failed to create web call' }, { status: 500 });
            }

            const transcriptChannel = transcriptChannelName(webCall.call_id);

            return NextResponse.json({
                data: {
                    provider: 'retell',
                    ...webCall,
                    ...(transcriptChannel ? { transcript_channel: transcriptChannel } : {}),
                }
            });
        } else if (agent.provider === 'vapi') {
            if (!providerKey) {
                return NextResponse.json({ error: 'No Vapi API key configured' }, { status: 400 });
            }

            // The public key must be from the same Vapi account as the private one
            const usesClientAccount = resolvedKeys.source.vapi === 'client';
            const { data: owner } = usesClientAccount
                ? await supabase.from('clients').select('vapi_public_key').eq('id', agent.client_id).eq('agency_id', user.agency.id).single()
                : await supabase.from('agencies').select('vapi_public_key').eq('id', user.agency.id).single();

            const vapiPublicKey = decrypt(owner?.vapi_public_key) ?? owner?.vapi_public_key;
            if (!vapiPublicKey) {
                return NextResponse.json({
                    error: usesClientAccount
                        ? 'This client has its own Vapi account, so test calls need its public key. Add it on the client\'s page under "Vapi Public Key".'
                        : 'Vapi Public Key is required for test calls. Add it in Settings under "Vapi Public Key".'
                }, { status: 400 });
            }

            // For Vapi, the web SDK handles call creation client-side using the public key.
            // We just return the public key and assistant ID so the client can connect.
            return NextResponse.json({
                data: {
                    provider: 'vapi',
                    vapi_public_key: vapiPublicKey,
                    assistant_id: agent.external_id,
                }
            });
        } else if (agent.provider === 'bland') {
            if (!providerKey) {
                return NextResponse.json({ error: 'No Bland API key configured' }, { status: 400 });
            }

            // Bland has no browser SDK — outbound phone call only.
            // Requires a phone_number in the request body.
            let body: { phone_number?: string } = {};
            try {
                body = await request.json();
            } catch {
                // Empty body is fine — we'll return an error below
            }

            const phoneNumber = body.phone_number;
            if (!phoneNumber || typeof phoneNumber !== 'string') {
                return NextResponse.json({
                    error: 'Bland agents require a phone number for test calls. Provide phone_number in the request body.'
                }, { status: 400 });
            }

            // Validate phone format (E.164-ish: starts with + and digits, or just digits)
            const cleaned = phoneNumber.replace(/[\s\-()]/g, '');
            if (!/^\+?\d{10,15}$/.test(cleaned)) {
                return NextResponse.json({ error: 'Invalid phone number format' }, { status: 400 });
            }

            // Block premium-rate numbers (900, 976, international premium prefixes)
            const digits = cleaned.replace(/^\+?1?/, ''); // Strip country code for US/CA
            const premiumPrefixes = ['900', '976', '550', '700'];
            if (premiumPrefixes.some(p => digits.startsWith(p))) {
                return NextResponse.json({ error: 'Premium-rate numbers are not allowed for test calls' }, { status: 400 });
            }
            // Block international premium (UK 09, AU 19, etc.)
            if (/^\+44(9|70)/.test(cleaned) || /^\+6119/.test(cleaned)) {
                return NextResponse.json({ error: 'Premium-rate numbers are not allowed for test calls' }, { status: 400 });
            }

            // Do-not-call list: this test call dials a real phone, so it is covered too.
            try {
                if (await isOnDoNotCallList(supabase, user.agency.id, cleaned)) {
                    return NextResponse.json({ error: DNC_BLOCKED_MESSAGE, code: 'do_not_call' }, { status: 409 });
                }
            } catch (err) {
                console.error('Do-not-call lookup failed:', err instanceof Error ? err.message : 'Unknown error');
                return NextResponse.json({ error: DNC_LOOKUP_FAILED_MESSAGE, code: 'do_not_call_check_failed' }, { status: 503 });
            }

            // Initiate outbound call via Bland API
            const blandResponse = await fetch('https://api.bland.ai/v1/calls', {
                method: 'POST',
                headers: {
                    'authorization': providerKey,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    phone_number: cleaned,
                    pathway_id: agent.external_id,
                    wait_for_greeting: true,
                    ...(blandKnowledgeBaseTools(agent.config).length > 0 ? { tools: blandKnowledgeBaseTools(agent.config) } : {}),
                }),
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (!blandResponse.ok) {
                console.error('Bland outbound call error:', blandResponse.status);
                return NextResponse.json({ error: 'Failed to initiate test call' }, { status: 500 });
            }

            const blandCall = await blandResponse.json();

            return NextResponse.json({
                data: {
                    provider: 'bland',
                    call_id: blandCall.call_id,
                    status: blandCall.status || 'queued',
                }
            });
        } else {
            return NextResponse.json({
                error: `Web calls are not yet supported for ${agent.provider} agents`
            }, { status: 400 });
        }
    } catch (error) {
        console.error('Error creating web call:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
