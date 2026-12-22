/**
 * Read and change an agent's settings on its voice provider. Used by the dashboard's agent
 * editor and by the AI assistant tools.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Agent, VoiceProvider } from '@/types';
import { updateRetellAgent, ensureRetellDraft, getRetellAgent, getRetellConversationFlow, getRetellLLM, updateRetellLLM, publishRetellAgent, retellModelFields, retellLLMModel, resolveRetellVoiceModel, type UpdateRetellLLMParams } from '@/lib/providers/retell';
import { type VapiAssistant, getVapiAssistant, updateVapiAssistant, extractVapiSystemPrompt, withVapiModel, withVapiSystemPrompt } from '@/lib/providers/vapi';
import { DEFAULT_MODELS } from '@/lib/constants/config';
import { vapiVoice } from '@/lib/constants/vapi-voices';
import { getBlandPathway, updateBlandPathway } from '@/lib/providers/bland';
import { getElevenLabsAgent, updateElevenLabsAgent } from '@/lib/providers/elevenlabs';
import { resolveProviderApiKeys, getProviderKey } from '@/lib/providers/resolve-keys';
import { ServiceError } from '@/lib/service-error';

/** The language an agent listens for. Empty when Vapi has a list of them, or detects it. */
function vapiLanguage(transcriber: VapiAssistant['transcriber']): string {
    return transcriber?.language || (transcriber?.languages ? '' : 'en');
}

export interface ProviderSettings {
    agent_name?: string;
    prompt?: string;
    first_message?: string;
    voice_id?: string;
    voice_provider?: string;
    voice_model?: string;
    /** A list when a Retell agent speaks several */
    language?: string | string[];
    responsiveness?: number;
    /** Retell only: what runs the agent. Only 'retell-llm' has a prompt and model we can change */
    engine?: string;
    /** Retell only; empty when the agent does not run on a Retell LLM */
    llm_id?: string;
    llm_model?: string;
    model_provider?: string;
    model?: string;
    /** Vapi only: speech recognition. Empty when the agent uses Vapi's default */
    transcriber?: { provider?: string; model?: string };
    enable_safety_guardrails?: boolean;
    safety_guardrails_categories?: unknown[];
}

/** The agent's current settings, straight from its provider. The caller checks access to the agent. */
export async function readProviderSettings(
    supabase: SupabaseClient,
    agencyId: string,
    agent: Pick<Agent, 'external_id' | 'provider' | 'config'> & { client_id?: string | null },
): Promise<ProviderSettings> {
    // Resolve API keys (client key → agency key fallback)
    const resolvedKeys = await resolveProviderApiKeys(supabase, agencyId, agent.client_id);
    const apiKey = getProviderKey(resolvedKeys, agent.provider as VoiceProvider);

    if (!apiKey) {
        throw new ServiceError(400, 'No API key configured for this provider');
    }

    /** Our saved copy of a text setting, for when the provider does not return it */
    const saved = (key: string) => {
        const value = agent.config?.[key];
        return typeof value === 'string' ? value : '';
    };

    // Fetch from provider
    if (agent.provider === 'retell') {
        try {
            const retellAgent = await getRetellAgent(apiKey, agent.external_id);

            // The prompt and model live on the agent's LLM or conversation flow. If that can't be
            // read, fail: an empty prompt here would be saved over the real one.
            const engine = retellAgent.response_engine;
            let llmPrompt = '';
            let llmId = '';
            let llmModel = '';
            let beginMessage = '';

            if (engine?.type === 'retell-llm' && engine.llm_id) {
                llmId = engine.llm_id;
                const llm = await getRetellLLM(apiKey, llmId);
                llmPrompt = llm.general_prompt || '';
                llmModel = retellLLMModel(llm);
                beginMessage = llm.begin_message || '';
            } else if (engine?.type === 'conversation-flow' && engine.conversation_flow_id) {
                const flow = await getRetellConversationFlow(apiKey, engine.conversation_flow_id, engine.version);
                llmPrompt = flow.global_prompt || '';
                llmModel = flow.model_config?.primary?.model || '';
            }

            return {
                agent_name: retellAgent.agent_name,
                voice_id: retellAgent.voice_id,
                // Empty means the voice's own default
                voice_model: retellAgent.voice_model || '',
                language: retellAgent.language,
                // Retell's default when unset
                responsiveness: retellAgent.responsiveness ?? 1,
                engine: engine?.type,
                llm_id: llmId,
                llm_model: llmModel,
                prompt: llmPrompt,
                first_message: beginMessage,
                enable_safety_guardrails: retellAgent.enable_safety_guardrails ?? false,
                safety_guardrails_categories: retellAgent.safety_guardrails_categories ?? [],
            };
        } catch (err) {
            console.error('Error fetching Retell agent:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to fetch from provider');
        }
    } else if (agent.provider === 'vapi') {
        try {
            const vapiAssistant = await getVapiAssistant(apiKey, agent.external_id);

            return {
                agent_name: vapiAssistant.name,
                voice_id: vapiAssistant.voice?.voiceId || '',
                voice_provider: vapiAssistant.voice?.provider || '',
                language: vapiLanguage(vapiAssistant.transcriber),
                transcriber: { provider: vapiAssistant.transcriber?.provider, model: vapiAssistant.transcriber?.model },
                prompt: extractVapiSystemPrompt(vapiAssistant.model),
                model_provider: vapiAssistant.model?.provider || '',
                model: vapiAssistant.model?.model || '',
                first_message: vapiAssistant.firstMessage || '',
            };
        } catch (err) {
            console.error('Error fetching Vapi assistant:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to fetch from provider');
        }
    } else if (agent.provider === 'bland') {
        try {
            const pathway = await getBlandPathway(apiKey, agent.external_id);

            return {
                agent_name: pathway.name,
                prompt: pathway.description || '',
                first_message: saved('first_message'),
            };
        } catch (err) {
            console.error('Error fetching Bland pathway:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to fetch from provider');
        }
    } else if (agent.provider === 'elevenlabs') {
        try {
            const elAgent = await getElevenLabsAgent(apiKey, agent.external_id);
            const convConfig = elAgent.conversation_config;

            return {
                agent_name: elAgent.name || '',
                voice_id: convConfig?.tts?.voice_id || '',
                voice_model: convConfig?.tts?.model_id || saved('voice_model'),
                language: convConfig?.agent?.language || 'en',
                prompt: convConfig?.agent?.prompt?.prompt || '',
                llm_model: convConfig?.agent?.prompt?.llm || saved('llm_model'),
                first_message: convConfig?.agent?.first_message || '',
            };
        } catch (err) {
            console.error('Error fetching ElevenLabs agent:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to fetch from provider');
        }
    }

    throw new ServiceError(400, 'No API key configured for this provider');
}

/**
 * Save changes to the provider and keep our copy in step. Only fields present in `body` change.
 * `live` is false when Retell saved the change but would not publish it to calls.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function updateProviderSettings(supabase: SupabaseClient, agencyId: string, agentId: string, body: any): Promise<{ live: boolean }> {
    let live = true;
    // Get the agent
    const { data: agent, error: agentError } = await supabase
        .from('agents')
        .select('external_id, provider, config, client_id')
        .eq('id', agentId)
        .eq('agency_id', agencyId)
        .single();

    if (agentError || !agent) {
        throw new ServiceError(404, 'Agent not found');
    }

    // Resolve API keys (client key → agency key fallback).
    // When a client assignment is changing, the caller passes _original_client_id
    // so we resolve keys from the workspace where the agent's external_id exists.
    const keyResolutionClientId = body._original_client_id !== undefined
        ? body._original_client_id   // Client assignment is changing — use original keys
        : agent.client_id;           // Normal update — use current keys
    const resolvedKeys = await resolveProviderApiKeys(supabase, agencyId, keyResolutionClientId);
    const apiKey = getProviderKey(resolvedKeys, agent.provider as VoiceProvider);

    if (!apiKey) {
        throw new ServiceError(400, 'No API key configured for this provider');
    }

    // Update on provider
    if (agent.provider === 'retell') {
        try {
            // First, get the current agent to find LLM ID
            const retellAgent = await getRetellAgent(apiKey, agent.external_id);

            // Update agent settings (name, voice, language, responsiveness, guardrails)
            const updateData: Record<string, unknown> = {};
            if (body.agent_name !== undefined) updateData.agent_name = body.agent_name;
            if (body.voice_id !== undefined) updateData.voice_id = body.voice_id;
            // Retell only accepts a voice model from the voice's own TTS provider
            // (an ElevenLabs model on a MiniMax voice is a 400). When the voice or
            // the model changes, send the model only if it fits, else null so the
            // voice's default applies.
            if (body.voice_id !== undefined || body.voice_model !== undefined) {
                const voiceId = body.voice_id ?? retellAgent.voice_id;
                const requested = body.voice_model !== undefined ? body.voice_model : retellAgent.voice_model;
                if (voiceId && (requested || body.voice_model !== undefined)) {
                    updateData.voice_model = await resolveRetellVoiceModel(apiKey, voiceId, requested);
                }
            }
            if (body.language !== undefined) updateData.language = body.language;
            if (body.responsiveness !== undefined) updateData.responsiveness = body.responsiveness;
            if (body.enable_safety_guardrails !== undefined) updateData.enable_safety_guardrails = body.enable_safety_guardrails;
            if (body.safety_guardrails_categories !== undefined) updateData.safety_guardrails_categories = body.safety_guardrails_categories;

            let changedOnRetell = false;
            const llmUpdate: UpdateRetellLLMParams = {};
            if (retellAgent.response_engine?.llm_id) {
                if (body.prompt !== undefined) llmUpdate.general_prompt = body.prompt;
                if (body.first_message !== undefined) llmUpdate.begin_message = body.first_message || null;
                if (body.llm_model !== undefined) Object.assign(llmUpdate, retellModelFields(body.llm_model));
            }

            // A published version is read-only on Retell; start a draft from it
            // before editing (an existing draft is used as is)
            if (Object.keys(updateData).length > 0 || Object.keys(llmUpdate).length > 0) {
                await ensureRetellDraft(apiKey, agent.external_id, retellAgent);
            }

            if (Object.keys(updateData).length > 0) {
                await updateRetellAgent(apiKey, agent.external_id, updateData);
                changedOnRetell = true;
            }

            // Update LLM prompt and/or model if provided
            if (retellAgent.response_engine?.llm_id && Object.keys(llmUpdate).length > 0) {
                await updateRetellLLM(apiKey, retellAgent.response_engine.llm_id, llmUpdate);
                changedOnRetell = true;
            }

            // Retell's update calls only change the draft; live calls use the
            // published version. Publish once so the saved changes reach calls.
            if (changedOnRetell) {
                try {
                    await publishRetellAgent(apiKey, agent.external_id);
                } catch (pubErr) {
                    live = false;
                    console.error('Retell publish after save failed:', pubErr instanceof Error ? pubErr.message : 'Unknown error');
                }
            }

            // Store in local config (use !== undefined checks to allow clearing values)
            const newConfig = {
                ...agent.config,
                agent_name: body.agent_name !== undefined ? body.agent_name : agent.config?.agent_name,
                voice_id: body.voice_id !== undefined ? body.voice_id : agent.config?.voice_id,
                voice_model: 'voice_model' in updateData ? (updateData.voice_model as string | null) ?? '' : agent.config?.voice_model,
                language: body.language !== undefined ? body.language : agent.config?.language,
                responsiveness: body.responsiveness !== undefined ? body.responsiveness : agent.config?.responsiveness,
                llm_prompt: body.prompt !== undefined ? body.prompt : agent.config?.llm_prompt,
                llm_model: body.llm_model !== undefined ? body.llm_model : agent.config?.llm_model,
                first_message: body.first_message !== undefined ? body.first_message : agent.config?.first_message,
                llm_id: retellAgent.response_engine?.llm_id,
                enable_safety_guardrails: body.enable_safety_guardrails !== undefined ? body.enable_safety_guardrails : agent.config?.enable_safety_guardrails,
                safety_guardrails_categories: body.safety_guardrails_categories !== undefined ? body.safety_guardrails_categories : agent.config?.safety_guardrails_categories,
            };

            await supabase
                .from('agents')
                .update({
                    config: newConfig,
                    ...(body.agent_name !== undefined ? { name: body.agent_name } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', agentId)
                .eq('agency_id', agencyId);

        } catch (err) {
            console.error('Error updating Retell agent:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to update agent on provider');
        }
    } else if (agent.provider === 'vapi') {
        try {
            // Fetch current assistant to preserve existing config structures
            const vapiAssistant = await getVapiAssistant(apiKey, agent.external_id);

            const updateData: Parameters<typeof updateVapiAssistant>[2] = {};

            if (body.agent_name !== undefined) updateData.name = body.agent_name;

            // Update model config (prompt, model selection, or both)
            if (body.prompt !== undefined || body.model !== undefined || body.model_provider !== undefined) {
                const currentPrompt = extractVapiSystemPrompt(vapiAssistant.model);
                const newPrompt = body.prompt !== undefined ? body.prompt : currentPrompt;
                const modelName = body.model !== undefined ? body.model : (vapiAssistant.model?.model || DEFAULT_MODELS.vapi.llm);

                // Always write messages: Vapi removed model.systemPrompt, so legacy
                // assistants are migrated to the messages format on first edit
                updateData.model = withVapiModel(vapiAssistant.model, modelName, withVapiSystemPrompt(vapiAssistant.model?.messages, newPrompt));
            }

            // Update voice config
            const oldVoice = vapiAssistant.voice;
            const voiceId = body.voice_id ?? oldVoice?.voiceId;
            const voiceProvider = body.voice_provider || oldVoice?.provider;
            // An empty ID means a provider was picked but no voice yet, so keep the old voice
            if (voiceId && voiceProvider && (voiceId !== oldVoice?.voiceId || voiceProvider !== oldVoice?.provider)) {
                const sameProvider = voiceProvider === oldVoice?.provider;
                updateData.voice = {
                    ...(voiceProvider === 'vapi' ? vapiVoice(voiceId) : {}),
                    provider: voiceProvider,
                    voiceId,
                    // Ranges differ between voice providers, so only carry these over within one
                    ...(sameProvider && oldVoice?.speed !== undefined ? { speed: oldVoice.speed } : {}),
                    ...(sameProvider && oldVoice?.stability !== undefined ? { stability: oldVoice.stability } : {}),
                };
            }

            // Update speech recognition. Vapi replaces the whole object, so keep the settings we don't edit
            const oldTranscriber = vapiAssistant.transcriber;
            const picked: { provider?: string; model?: string } = body.transcriber?.provider ? body.transcriber : oldTranscriber ?? { provider: 'deepgram' };
            const newTranscriber = !!body.transcriber?.provider
                && (picked.provider !== oldTranscriber?.provider || (picked.model || undefined) !== oldTranscriber?.model);
            const newLanguage = !!body.language && body.language !== vapiLanguage(oldTranscriber);
            if (newTranscriber || newLanguage) {
                const language = body.language || oldTranscriber?.language;
                updateData.transcriber = {
                    ...(picked.provider === oldTranscriber?.provider ? oldTranscriber : { fallbackPlan: oldTranscriber?.fallbackPlan }),
                    provider: picked.provider!,
                    model: picked.model || undefined,
                    ...(language ? { language } : {}),
                };
                // A picked language replaces a list of them
                if (newLanguage) delete updateData.transcriber.languages;
            }

            if (body.first_message !== undefined) updateData.firstMessage = body.first_message;

            if (Object.keys(updateData).length > 0) {
                await updateVapiAssistant(apiKey, agent.external_id, updateData);
            }

            // Store in local config (use !== undefined checks to allow clearing values)
            const newConfig = {
                ...agent.config,
                agent_name: body.agent_name !== undefined ? body.agent_name : agent.config?.agent_name,
                prompt: body.prompt !== undefined ? body.prompt : agent.config?.prompt,
                voice_id: updateData.voice?.voiceId ?? vapiAssistant.voice?.voiceId ?? agent.config?.voice_id,
                voice_provider: updateData.voice?.provider ?? vapiAssistant.voice?.provider ?? agent.config?.voice_provider,
                language: body.language !== undefined ? body.language : agent.config?.language,
                model_provider: body.model_provider !== undefined ? body.model_provider : agent.config?.model_provider,
                model: body.model !== undefined ? body.model : agent.config?.model,
                first_message: body.first_message !== undefined ? body.first_message : agent.config?.first_message,
            };

            await supabase
                .from('agents')
                .update({
                    config: newConfig,
                    ...(body.agent_name !== undefined ? { name: body.agent_name } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', agentId)
                .eq('agency_id', agencyId);

        } catch (err) {
            console.error('Error updating Vapi assistant:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to update agent on provider');
        }
    } else if (agent.provider === 'bland') {
        try {
            const updateData: Partial<{ name: string; description: string }> = {};

            if (body.agent_name !== undefined) updateData.name = body.agent_name;
            if (body.prompt !== undefined) updateData.description = body.prompt;

            if (Object.keys(updateData).length > 0) {
                await updateBlandPathway(apiKey, agent.external_id, updateData);
            }

            // Store in local config (use !== undefined checks to allow clearing values)
            // Store in local config (first_message stored locally — not supported by Bland API)
            const newConfig = {
                ...agent.config,
                agent_name: body.agent_name !== undefined ? body.agent_name : agent.config?.agent_name,
                prompt: body.prompt !== undefined ? body.prompt : agent.config?.prompt,
                first_message: body.first_message !== undefined ? body.first_message : agent.config?.first_message,
            };

            await supabase
                .from('agents')
                .update({
                    config: newConfig,
                    ...(body.agent_name !== undefined ? { name: body.agent_name } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', agentId)
                .eq('agency_id', agencyId);

        } catch (err) {
            console.error('Error updating Bland pathway:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to update agent on provider');
        }
    } else if (agent.provider === 'elevenlabs') {
        try {
            const updateData: Parameters<typeof updateElevenLabsAgent>[2] = {};

            if (body.agent_name !== undefined) updateData.name = body.agent_name;
            if (body.prompt !== undefined) updateData.prompt = body.prompt;
            if (body.first_message !== undefined) updateData.firstMessage = body.first_message;
            if (body.llm_model !== undefined) updateData.llmModel = body.llm_model;
            if (body.voice_model !== undefined) updateData.voiceModel = body.voice_model;
            if (body.voice_id !== undefined) updateData.voiceId = body.voice_id;
            if (body.language !== undefined) updateData.language = body.language;

            if (Object.keys(updateData).length > 0) {
                await updateElevenLabsAgent(apiKey, agent.external_id, updateData);
            }

            // Store in local config
            const newConfig = {
                ...agent.config,
                agent_name: body.agent_name !== undefined ? body.agent_name : agent.config?.agent_name,
                prompt: body.prompt !== undefined ? body.prompt : agent.config?.prompt,
                first_message: body.first_message !== undefined ? body.first_message : agent.config?.first_message,
                llm_model: body.llm_model !== undefined ? body.llm_model : agent.config?.llm_model,
                voice_model: body.voice_model !== undefined ? body.voice_model : agent.config?.voice_model,
                voice_id: body.voice_id !== undefined ? body.voice_id : agent.config?.voice_id,
                language: body.language !== undefined ? body.language : agent.config?.language,
            };

            await supabase
                .from('agents')
                .update({
                    config: newConfig,
                    ...(body.agent_name !== undefined ? { name: body.agent_name } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', agentId)
                .eq('agency_id', agencyId);

        } catch (err) {
            console.error('Error updating ElevenLabs agent:', err instanceof Error ? err.message : 'Unknown error');
            throw new ServiceError(500, 'Failed to update agent on provider');
        }
    } else {
        throw new ServiceError(400, 'No API key configured for this provider');
    }

    return { live };
}
