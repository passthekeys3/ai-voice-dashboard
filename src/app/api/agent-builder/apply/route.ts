import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { getTemplateById, getTemplateActions } from '@/lib/agent-builder/templates';
import { publishRetellAgent, retellModelFields, resolveRetellVoiceModel, REQUIRED_WEBHOOK_EVENTS } from '@/lib/providers/retell';
import { createElevenLabsAgent } from '@/lib/providers/elevenlabs';
import { ensureElevenLabsWebhook } from '@/lib/providers/elevenlabs-webhook';
import { createBlandPathway } from '@/lib/providers/bland';
import { resolveProviderApiKeys, autoSelectProvider } from '@/lib/providers/resolve-keys';
import { isValidUuid } from '@/lib/validation';
import { withErrorHandling } from '@/lib/api/response';
import { MAX_PROMPT_LENGTH, VOICE_PROVIDERS, DEFAULT_MODELS, vapiModelProvider, isRetellS2SModel } from '@/lib/constants/config';
const MAX_NAME_LENGTH = 200;
const MAX_FIRST_MESSAGE_LENGTH = 1000;
const MAX_VOICE_ID_LENGTH = 200;
const PROVIDER_API_TIMEOUT = 15_000;

/** Convert BCP 47 short codes to full locale for Retell (requires region suffix) */
function toRetellLanguage(lang: string): string {
    // Already has region suffix (e.g. en-US, es-ES)
    if (lang.includes('-')) return lang;
    // Map common short codes to their default region
    const defaults: Record<string, string> = {
        en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE',
        pt: 'pt-BR', it: 'it-IT', ja: 'ja-JP', ko: 'ko-KR',
        zh: 'zh-CN', nl: 'nl-NL', pl: 'pl-PL', hi: 'hi-IN',
    };
    return defaults[lang] || `${lang}-${lang.toUpperCase()}`;
}

// POST /api/agent-builder/apply - Create agent + optional workflows
export const POST = withErrorHandling(async (request: NextRequest) => {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let body;
        try {
            body = await request.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
        }

        const { draft, client_id, phone_number_id } = body;

        // Validate required draft fields with length limits
        if (!draft?.name || typeof draft.name !== 'string' || !draft.name.trim()) {
            return NextResponse.json({ error: 'Agent name is required' }, { status: 400 });
        }
        if (draft.name.length > MAX_NAME_LENGTH) {
            return NextResponse.json({ error: `Agent name must be under ${MAX_NAME_LENGTH} characters` }, { status: 400 });
        }
        // Voice is required for all providers except Bland (pathway-level voices)
        if (draft.provider !== 'bland') {
            if (!draft?.voiceId || typeof draft.voiceId !== 'string') {
                return NextResponse.json({ error: 'Voice selection is required' }, { status: 400 });
            }
            if (draft.voiceId.length > MAX_VOICE_ID_LENGTH) {
                return NextResponse.json({ error: 'Invalid voice ID' }, { status: 400 });
            }
            if (!/^[a-zA-Z0-9_\-.:]+$/.test(draft.voiceId)) {
                return NextResponse.json({ error: 'Invalid voice ID format' }, { status: 400 });
            }
        }
        if (!draft?.systemPrompt || typeof draft.systemPrompt !== 'string' || !draft.systemPrompt.trim()) {
            return NextResponse.json({ error: 'System prompt is required' }, { status: 400 });
        }
        if (draft.systemPrompt.length > MAX_PROMPT_LENGTH) {
            return NextResponse.json({ error: `System prompt must be under ${MAX_PROMPT_LENGTH} characters` }, { status: 400 });
        }

        // Validate optional string fields
        const safeName = draft.name.trim().slice(0, MAX_NAME_LENGTH);
        const safeSystemPrompt = draft.systemPrompt.trim().slice(0, MAX_PROMPT_LENGTH);
        const safeFirstMessage = typeof draft.firstMessage === 'string'
            ? draft.firstMessage.slice(0, MAX_FIRST_MESSAGE_LENGTH)
            : '';
        const safeVoiceName = typeof draft.voiceName === 'string'
            ? draft.voiceName.slice(0, MAX_NAME_LENGTH)
            : undefined;
        // BCP 47 language tag: "en", "en-US", "es", "fr-CA", etc.
        const safeLanguage = typeof draft.language === 'string' && /^[a-z]{2}(-[A-Z]{2})?$/.test(draft.language)
            ? draft.language
            : 'en';

        // Validate UUID format for IDs
        if (client_id && (typeof client_id !== 'string' || !isValidUuid(client_id))) {
            return NextResponse.json({ error: 'Invalid client ID format' }, { status: 400 });
        }
        if (phone_number_id && (typeof phone_number_id !== 'string' || !isValidUuid(phone_number_id))) {
            return NextResponse.json({ error: 'Invalid phone number ID format' }, { status: 400 });
        }

        const supabase = await createClient();

        // Validate client_id belongs to this agency
        if (client_id) {
            const { data: client } = await supabase
                .from('clients')
                .select('id')
                .eq('id', client_id)
                .eq('agency_id', user.agency.id)
                .single();

            if (!client) {
                return NextResponse.json({ error: 'Client not found' }, { status: 404 });
            }
        }

        // Resolve provider API keys (client key takes precedence over agency key)
        const resolvedKeys = await resolveProviderApiKeys(supabase, user.agency.id, client_id);

        // Use the provider from draft if specified and valid, otherwise auto-select
        const requestedProvider = draft.provider as string | undefined;

        let provider: string | null = null;
        let apiKey: string | null = null;

        if (
            requestedProvider &&
            (VOICE_PROVIDERS as readonly string[]).includes(requestedProvider) &&
            resolvedKeys[`${requestedProvider}_api_key` as keyof typeof resolvedKeys]
        ) {
            // User explicitly chose a provider and it has a valid API key
            provider = requestedProvider;
            apiKey = resolvedKeys[`${requestedProvider}_api_key` as 'retell_api_key' | 'vapi_api_key' | 'bland_api_key' | 'elevenlabs_api_key'] as string;
        } else {
            // Auto-select: Retell → Vapi → Bland
            const auto = autoSelectProvider(resolvedKeys);
            if (auto) {
                provider = auto.provider;
                apiKey = auto.apiKey;
            }
        }

        if (!provider || !apiKey) {
            return NextResponse.json(
                { error: 'No voice provider API key configured. Add a Retell, Vapi, Bland, or ElevenLabs key in Settings.' },
                { status: 400 }
            );
        }

        // Create agent on provider
        const appUrl = process.env.NEXT_PUBLIC_APP_URL || `https://${process.env.VERCEL_URL}`;
        let externalId: string;
        let retellVoiceModel: string | null = null;

        if (provider === 'retell') {
            // Step 1: Create a Retell LLM with the prompt and first message
            const llmResponse = await fetch('https://api.retellai.com/create-retell-llm', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    general_prompt: safeSystemPrompt,
                    begin_message: safeFirstMessage || null,
                    ...retellModelFields(draft.llmModel || DEFAULT_MODELS.retell.llm),
                    start_speaker: 'agent',
                }),
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (!llmResponse.ok) {
                console.error('Retell create LLM error:', llmResponse.status, await llmResponse.text());
                return NextResponse.json(
                    { error: 'Failed to create agent on voice provider' },
                    { status: 500 }
                );
            }

            const retellLlm = await llmResponse.json();

            // Step 2: Create the agent with the LLM ID. Only send a voice model that
            // fits the voice's own TTS provider; Retell rejects the rest with a 400.
            retellVoiceModel = isRetellS2SModel(draft.llmModel || DEFAULT_MODELS.retell.llm)
                ? null
                : await resolveRetellVoiceModel(apiKey, draft.voiceId, draft.voiceModel || DEFAULT_MODELS.retell.voice);
            const retellResponse = await fetch('https://api.retellai.com/create-agent', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    agent_name: safeName,
                    voice_id: draft.voiceId,
                    ...(retellVoiceModel ? { voice_model: retellVoiceModel } : {}),
                    response_engine: {
                        type: 'retell-llm',
                        llm_id: retellLlm.llm_id,
                    },
                    enable_backchannel: true,
                    language: toRetellLanguage(safeLanguage),
                    webhook_url: `${process.env.NEXT_PUBLIC_APP_URL || `https://${process.env.VERCEL_URL}`}/api/webhooks/retell`,
                    webhook_events: [...REQUIRED_WEBHOOK_EVENTS],
                }),
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (!retellResponse.ok) {
                console.error('Retell create agent error:', retellResponse.status, await retellResponse.text());
                return NextResponse.json(
                    { error: 'Failed to create agent on voice provider' },
                    { status: 500 }
                );
            }

            const retellAgent = await retellResponse.json();
            externalId = retellAgent.agent_id;

            // Publish so webhook config takes effect on live calls
            try {
                await publishRetellAgent(apiKey, retellAgent.agent_id);
            } catch (pubErr) {
                console.error('Failed to publish agent after creation:', pubErr);
            }
        } else if (provider === 'vapi') {
            // Vapi agent creation
            const vapiResponse = await fetch('https://api.vapi.ai/assistant', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    name: safeName,
                    voice: { provider: '11labs', voiceId: draft.voiceId },
                    firstMessage: safeFirstMessage || undefined,
                    model: {
                        provider: vapiModelProvider(draft.llmModel || DEFAULT_MODELS.vapi.llm),
                        model: draft.llmModel || DEFAULT_MODELS.vapi.llm,
                        messages: [
                            {
                                role: 'system',
                                content: safeSystemPrompt,
                            },
                        ],
                    },
                    server: { url: `${appUrl}/api/webhooks/vapi` },
                }),
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (!vapiResponse.ok) {
                console.error('Vapi create agent error:', vapiResponse.status, await vapiResponse.text());
                return NextResponse.json(
                    { error: 'Failed to create agent on voice provider' },
                    { status: 500 }
                );
            }

            const vapiAgent = await vapiResponse.json();
            externalId = vapiAgent.id;
        } else if (provider === 'elevenlabs') {
            // ElevenLabs agent creation
            const elevenlabsAgent = await createElevenLabsAgent(apiKey, {
                name: safeName,
                prompt: safeSystemPrompt,
                firstMessage: safeFirstMessage || undefined,
                llmModel: draft.llmModel,
                voiceModel: draft.voiceModel,
                voiceId: draft.voiceId,
                language: safeLanguage,
                postCallWebhookId: await ensureElevenLabsWebhook(apiKey),
            });

            externalId = elevenlabsAgent.agent_id;
        } else {
            // Bland pathway creation
            // Uses Pathways (visual flowcharts) as the agent concept.
            // Programmatic creation creates a minimal pathway — users refine it in the Bland dashboard.
            try {
                const blandPathway = await createBlandPathway(apiKey, {
                    name: safeName,
                    description: safeSystemPrompt,
                });
                externalId = blandPathway.id;
            } catch (err) {
                console.error('Bland create pathway error:', err instanceof Error ? err.message : 'Unknown error');
                return NextResponse.json(
                    { error: 'Failed to create agent on voice provider' },
                    { status: 500 }
                );
            }
        }

        // Store in database
        const agentConfig: Record<string, unknown> = {
            voice_id: draft.voiceId,
            voice_name: safeVoiceName,
            system_prompt: safeSystemPrompt,
            first_message: safeFirstMessage || undefined,
            language: safeLanguage,
        };
        if (provider === 'retell') {
            agentConfig.voice_model = retellVoiceModel ?? '';
            agentConfig.llm_model = draft.llmModel || DEFAULT_MODELS.retell.llm;
        } else if (provider === 'vapi') {
            agentConfig.voice_provider = '11labs';
            agentConfig.llm_model = draft.llmModel || DEFAULT_MODELS.vapi.llm;
            agentConfig.llm_provider = vapiModelProvider(agentConfig.llm_model as string);
        } else if (provider === 'elevenlabs') {
            agentConfig.voice_model = draft.voiceModel || DEFAULT_MODELS.elevenlabs.voice;
            agentConfig.llm_model = draft.llmModel || DEFAULT_MODELS.elevenlabs.llm;
        }

        const { data: agent, error: dbError } = await supabase
            .from('agents')
            .insert({
                agency_id: user.agency.id,
                client_id: client_id || null,
                name: safeName,
                external_id: externalId,
                provider,
                is_active: true,
                config: agentConfig,
            })
            .select()
            .single();

        if (dbError) {
            console.error('Error saving agent to DB:', dbError.code);
            return NextResponse.json({ error: 'Failed to save agent' }, { status: 500 });
        }

        // Assign phone number if specified (with race condition protection)
        if (phone_number_id) {
            const { data: phoneNumber } = await supabase
                .from('phone_numbers')
                .select('external_id, agent_id')
                .eq('id', phone_number_id)
                .eq('agency_id', user.agency.id)
                .is('agent_id', null)
                .single();

            if (phoneNumber?.external_id) {
                if (provider === 'retell') {
                    const phoneUpdateRes = await fetch(`https://api.retellai.com/update-phone-number/${encodeURIComponent(phoneNumber.external_id)}`, {
                        method: 'PATCH',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            inbound_agents: [{ agent_id: externalId, weight: 100 }],
                        }),
                        signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
                    });
                    if (!phoneUpdateRes.ok) {
                        console.warn('Failed to update phone number in Retell:', phoneUpdateRes.status);
                    }
                } else if (provider === 'vapi') {
                    const phoneUpdateRes = await fetch(`https://api.vapi.ai/phone-number/${encodeURIComponent(phoneNumber.external_id)}`, {
                        method: 'PATCH',
                        headers: {
                            'Authorization': `Bearer ${apiKey}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            assistantId: externalId,
                        }),
                        signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
                    });
                    if (!phoneUpdateRes.ok) {
                        console.warn('Failed to update phone number in Vapi:', phoneUpdateRes.status);
                    }
                } else if (provider === 'bland') {
                    const phoneUpdateRes = await fetch(`https://api.bland.ai/v1/inbound/${encodeURIComponent(phoneNumber.external_id)}`, {
                        method: 'POST',
                        headers: {
                            'Authorization': apiKey,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            pathway_id: externalId,
                            webhook: `${appUrl}/api/webhooks/bland`,
                        }),
                        signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
                    });
                    if (!phoneUpdateRes.ok) {
                        console.warn('Failed to update phone number in Bland:', phoneUpdateRes.status);
                    }
                }

                await supabase
                    .from('phone_numbers')
                    .update({ agent_id: agent.id, inbound_agent_id: agent.id, updated_at: new Date().toISOString() })
                    .eq('id', phone_number_id)
                    .is('agent_id', null);
            }
        }

        // Create workflows for enabled integrations
        const workflowsCreated: string[] = [];
        const workflowsFailed: string[] = [];
        const enabledIntegrations = Array.isArray(draft.integrations)
            ? draft.integrations.filter(
                (i: { enabled?: boolean; crm?: string; templateId?: string }) =>
                    i.enabled &&
                    typeof i.templateId === 'string' &&
                    (i.crm === 'ghl' || i.crm === 'hubspot') // CRM allowlist
            )
            : [];

        for (const integration of enabledIntegrations) {
            const template = getTemplateById(integration.templateId);
            if (!template) continue;

            const actions = getTemplateActions(template, integration.crm as 'ghl' | 'hubspot');
            if (actions.length === 0) continue;

            const { data: workflow, error: workflowError } = await supabase
                .from('workflows')
                .insert({
                    agency_id: user.agency.id,
                    agent_id: agent.id,
                    name: `${safeName} - ${template.name}`,
                    description: template.description,
                    trigger: template.trigger,
                    conditions: template.conditions,
                    actions,
                    is_active: true,
                })
                .select('id')
                .single();

            if (workflowError) {
                console.error(`Error creating workflow ${template.id}:`, workflowError);
                workflowsFailed.push(template.name);
            } else if (workflow) {
                workflowsCreated.push(workflow.id);
            }
        }

        return NextResponse.json({
            data: {
                agent_id: agent.id,
                external_id: externalId,
                provider,
                workflows_created: workflowsCreated.length,
                ...(workflowsFailed.length > 0 && {
                    workflows_failed: workflowsFailed,
                    warning: `${workflowsFailed.length} workflow(s) could not be created: ${workflowsFailed.join(', ')}`,
                }),
            },
        }, { status: 201 });
    } catch (error) {
        console.error('Error in agent-builder apply:', error instanceof Error ? error.message : error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500 }
        );
    }
});
