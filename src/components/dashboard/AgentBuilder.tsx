'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { AgentBuilderChat } from './AgentBuilderChat';
import { AgentBuilderPreview } from './AgentBuilderPreview';
import type {
    AgentDraft,
    BuilderMessage,
    BuilderContext,
    LLMBuilderResponse,
    VoiceRecommendation,
    VoiceCharacteristics,
    IntegrationSelection,
} from '@/lib/agent-builder/types';
import { getAvailableTemplates } from '@/lib/agent-builder/templates';
import type { VoiceProvider } from '@/types';
import { matchVoicesToDescription } from '@/lib/agent-builder/llm';
import { clearDraft, loadDraft, storeDraft } from '@/lib/agent-builder/saved-draft';
import { ConnectProviderDialog } from './ConnectProviderDialog';
import { loadClient } from '@/lib/supabase/on-demand';
import { defaultModelsFor } from '@/lib/constants/config';
import { errorText } from '@/lib/error-text';

/** Data returned from the apply API after successful agent creation */
export interface CreatedAgentData {
    agent_id: string;
    external_id: string;
    provider: string;
    workflows_created: number;
    phone_number?: string;
}

interface AgentBuilderProps {
    clients: { id: string; name: string; hasRetellKey?: boolean; hasVapiKey?: boolean; hasBlandKey?: boolean }[];
    phoneNumbers: { id: string; phone_number: string; nickname?: string; agent_id?: string | null }[];
    context: BuilderContext;
    availableProviders: VoiceProvider[];
    agencyId: string;
    /** The agency has no voice account yet: build first, ask for a key when they save */
    needsProvider?: boolean;
    /** What they described on the homepage before signing up; sent once, on arrival */
    initialPrompt?: string;
}

let messageIdCounter = 0;
function generateMessageId(role: string) {
    return `msg-${Date.now()}-${++messageIdCounter}-${role}`;
}

export function AgentBuilder({
    clients,
    phoneNumbers,
    context,
    availableProviders: initialProviders,
    agencyId,
    needsProvider: initiallyNeedsProvider = false,
    initialPrompt,
}: AgentBuilderProps) {
    const defaultProvider = initialProviders[0] || 'retell';
    const [availableProviders, setAvailableProviders] = useState(initialProviders);
    const [needsProvider, setNeedsProvider] = useState(initiallyNeedsProvider);
    // Set while the connect dialog is open: what to create once they have a key
    const [pendingCreate, setPendingCreate] = useState<{ clientId?: string; phoneNumberId?: string } | null>(null);
    const [wasRestored, setWasRestored] = useState(false);
    const [messages, setMessages] = useState<BuilderMessage[]>([]);
    const [draft, setDraft] = useState<AgentDraft>({
        name: '',
        provider: defaultProvider,
        systemPrompt: '',
        firstMessage: '',
        voiceId: '',
        voiceName: '',
        ...defaultModelsFor(defaultProvider),
        language: 'en',
        integrations: [],
    });
    const [isStreaming, setIsStreaming] = useState(false);
    const [voiceRecommendations, setVoiceRecommendations] = useState<VoiceRecommendation[]>([]);
    const [isCreating, setIsCreating] = useState(false);
    const [createdAgent, setCreatedAgent] = useState<CreatedAgentData | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Refs for latest state (avoids stale closures in async callbacks)
    const messagesRef = useRef<BuilderMessage[]>(messages);
    const draftRef = useRef<AgentDraft>(draft);
    useEffect(() => {
        messagesRef.current = messages;
        draftRef.current = draft;
    }, [messages, draft]);

    // AbortController for cancelling in-flight stream requests
    const abortControllerRef = useRef<AbortController | null>(null);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            abortControllerRef.current?.abort();
        };
    }, []);

    // Memoize available templates (stable reference)
    const availableTemplates = useMemo(
        () => getAvailableTemplates(context.hasGHL, context.hasHubSpot, context.hasGCal, context.hasCalendly, context.hasSlack),
        [context.hasGHL, context.hasHubSpot, context.hasGCal, context.hasCalendly, context.hasSlack]
    );

    /** Resolves to the best match, or undefined when there are no voices to pick from. */
    const fetchAndMatchVoices = useCallback(async (characteristics: VoiceCharacteristics, provider?: string): Promise<VoiceRecommendation | undefined> => {
        try {
            const providerParam = provider || draftRef.current.provider;
            const url = providerParam ? `/api/voices?provider=${providerParam}` : '/api/voices';
            const response = await fetch(url);
            if (!response.ok) return;

            const { data: voices } = await response.json();
            if (!voices || voices.length === 0) return;

            // Reuse shared scoring logic (includes gender, accent, age-range, and preview bonus)
            const topVoices = matchVoicesToDescription(characteristics, voices);

            setVoiceRecommendations(topVoices);

            // Auto-select the top voice only if none currently selected (via functional setter)
            if (topVoices.length > 0) {
                setDraft(prev => {
                    if (!prev.voiceId) {
                        return {
                            ...prev,
                            voiceId: topVoices[0].voice_id,
                            voiceName: topVoices[0].name,
                        };
                    }
                    return prev;
                });
            }
            return topVoices[0];
        } catch (err) {
            console.error('Failed to fetch voices:', err);
        }
    }, []);

    const handleLLMResult = useCallback((result: LLMBuilderResponse, messageId: string) => {
        // Show the reply before any early return. An empty one would leave the spinner up.
        const reply = result.message.trim()
            ? result.message
            : result.updates ? 'Done. Check the preview.' : 'No reply came back. Please try again.';
        setMessages(prev =>
            prev.map(m => m.id === messageId
                ? { ...m, content: reply }
                : m
            )
        );

        if (!result.updates) return;

        const updates = result.updates;

        // Apply only known fields to draft (defense against unexpected LLM output)
        setDraft(prev => {
            const newDraft = { ...prev };
            if (typeof updates.name === 'string' && updates.name) newDraft.name = updates.name;
            if (typeof updates.systemPrompt === 'string' && updates.systemPrompt) newDraft.systemPrompt = updates.systemPrompt;
            if (typeof updates.firstMessage === 'string' && updates.firstMessage) newDraft.firstMessage = updates.firstMessage;
            if (typeof updates.language === 'string' && updates.language) newDraft.language = updates.language;
            return newDraft;
        });

        // Handle voice recommendations
        if (updates.voiceCharacteristics) {
            lastVoiceCharacteristicsRef.current = updates.voiceCharacteristics;
            // Without a voice account there are none to list; one is matched when they connect
            if (!needsProvider) fetchAndMatchVoices(updates.voiceCharacteristics);
        }

        // Handle integration suggestions
        if (Array.isArray(updates.integrationSuggestions) && updates.integrationSuggestions.length > 0) {
            // Determine primary CRM for integration suggestions
            const primaryCrm: IntegrationSelection['crm'] | null = context.hasGHL ? 'ghl' : context.hasHubSpot ? 'hubspot' : context.hasGCal ? 'gcal' : context.hasCalendly ? 'calendly' : context.hasSlack ? 'slack' : null;
            if (!primaryCrm) return; // Skip integration suggestions if no integrations configured
            const suggestions: IntegrationSelection[] = updates.integrationSuggestions
                .filter((id): id is string => typeof id === 'string')
                .map(templateId => {
                    const template = availableTemplates.find(t => t.id === templateId);
                    if (!template) return null;
                    // Pick the best CRM for this specific template based on which has actions
                    let crm = primaryCrm;
                    const primaryActions = template.actions[primaryCrm as keyof typeof template.actions];
                    if (!primaryActions || primaryActions.length === 0) {
                        // Fallback: find first integration that has actions for this template
                        const fallbacks: IntegrationSelection['crm'][] = ['ghl', 'hubspot', 'gcal', 'calendly', 'slack'];
                        const contextMap: Record<string, boolean> = { ghl: context.hasGHL, hubspot: context.hasHubSpot, gcal: context.hasGCal, calendly: context.hasCalendly, slack: context.hasSlack };
                        for (const fb of fallbacks) {
                            const fbActions = template.actions[fb as keyof typeof template.actions];
                            if (contextMap[fb] && fbActions && fbActions.length > 0) {
                                crm = fb;
                                break;
                            }
                        }
                    }
                    return {
                        templateId: template.id,
                        name: template.name,
                        description: template.description,
                        enabled: true,
                        crm,
                    };
                })
                .filter((s): s is IntegrationSelection => s !== null);

            if (suggestions.length > 0) {
                setDraft(prev => ({
                    ...prev,
                    integrations: suggestions,
                }));
            }
        }
    }, [context.hasGHL, context.hasHubSpot, context.hasGCal, context.hasCalendly, context.hasSlack, availableTemplates, fetchAndMatchVoices, needsProvider]);

    /** Resolves to true once a reply has arrived. */
    const handleSendMessage = useCallback(async (content: string): Promise<boolean> => {
        if (!content.trim() || isStreaming) return false;

        // Cancel any in-flight request
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const userMessage: BuilderMessage = {
            id: generateMessageId('user'),
            role: 'user',
            content: content.trim(),
            timestamp: Date.now(),
        };

        const assistantMessageId = generateMessageId('assistant');
        const assistantMessage: BuilderMessage = {
            id: assistantMessageId,
            role: 'assistant',
            content: '',
            timestamp: Date.now(),
        };

        setMessages(prev => [...prev, userMessage, assistantMessage]);
        setIsStreaming(true);
        setError(null);

        try {
            // Use ref for latest messages to avoid stale closure
            const history = messagesRef.current
                .filter(m => m.content)
                .map(m => ({ role: m.role, content: m.content }));

            const currentDraft = draftRef.current;

            const response = await fetch('/api/agent-builder/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: content.trim(),
                    history,
                    draft: currentDraft.name || currentDraft.systemPrompt || currentDraft.firstMessage ? currentDraft : null,
                    context: {
                        hasGHL: context.hasGHL,
                        hasHubSpot: context.hasHubSpot,
                        hasGCal: context.hasGCal,
                        hasCalendly: context.hasCalendly,
                        hasSlack: context.hasSlack,
                    },
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorText(errorData, 'Failed to generate response'));
            }

            if (!response.body) {
                throw new Error('No response stream');
            }

            // Read the stream
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let _fullMessage = '';
            let gotResult = false;

            const processLine = (line: string) => {
                if (!line.trim()) return;
                try {
                    const chunk = JSON.parse(line);

                    if (chunk.type === 'text_delta') {
                        // Accumulate raw text but don't display it —
                        // Claude returns JSON, not user-facing prose.
                        // The clean message is extracted from the 'result' event.
                        _fullMessage += chunk.text;
                    } else if (chunk.type === 'result') {
                        const result = chunk.data as LLMBuilderResponse;
                        handleLLMResult(result, assistantMessageId);
                        gotResult = true;
                    } else if (chunk.type === 'error') {
                        throw new Error(chunk.error);
                    }
                } catch (parseError) {
                    // Skip malformed chunks
                    if (parseError instanceof SyntaxError) return;
                    throw parseError;
                }
            };

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    processLine(line);
                }
            }

            // Process any remaining data in the buffer after stream ends
            if (buffer.trim()) {
                processLine(buffer);
            }
            return gotResult;
        } catch (err) {
            // Ignore abort errors (user navigated away or sent new message)
            if (err instanceof DOMException && err.name === 'AbortError') return false;

            const errorMsg = err instanceof Error ? err.message : 'Something went wrong';
            setError(errorMsg);
            // Update assistant message with error
            setMessages(prev => {
                const updated = [...prev];
                const last = updated[updated.length - 1];
                if (last?.role === 'assistant' && !last.content) {
                    updated[updated.length - 1] = {
                        ...last,
                        content: 'Sorry, something went wrong. Please try again.',
                    };
                }
                return updated;
            });
            return false;
        } finally {
            setIsStreaming(false);
        }
    }, [isStreaming, context.hasGHL, context.hasHubSpot, context.hasGCal, context.hasCalendly, context.hasSlack, handleLLMResult]);

    // Track last voice characteristics so we can re-match when provider changes
    const lastVoiceCharacteristicsRef = useRef<VoiceCharacteristics | null>(null);

    const handleDraftUpdate = useCallback((updates: Partial<AgentDraft>) => {
        setDraft(prev => {
            const newDraft = { ...prev, ...updates };

            // When provider changes, clear voice selection and reset model defaults
            if (updates.provider && updates.provider !== prev.provider) {
                newDraft.voiceId = '';
                newDraft.voiceName = '';
                Object.assign(newDraft, defaultModelsFor(updates.provider));
            }

            return newDraft;
        });

        // When provider changes, re-fetch voices for the new provider
        if (updates.provider) {
            setVoiceRecommendations([]);
            const lastChars = lastVoiceCharacteristicsRef.current;
            if (lastChars) {
                fetchAndMatchVoices(lastChars, updates.provider);
            }
        }
    }, [fetchAndMatchVoices]);

    const handleVoiceSelect = useCallback((voiceId: string, voiceName: string) => {
        setDraft(prev => ({ ...prev, voiceId, voiceName }));
    }, []);

    const createAgent = useCallback(async (currentDraft: AgentDraft, clientId?: string, phoneNumberId?: string) => {
        if (isCreating) return;

        if (!currentDraft.name || (!currentDraft.voiceId && currentDraft.provider !== 'bland') || !currentDraft.systemPrompt) {
            setError('Please complete the agent name, voice, and system prompt before creating.');
            return;
        }

        setIsCreating(true);
        setError(null);

        try {
            const response = await fetch('/api/agent-builder/apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    draft: currentDraft,
                    client_id: clientId || null,
                    phone_number_id: phoneNumberId || null,
                }),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorText(errorData, 'Failed to create agent'));
            }

            const { data } = await response.json();

            // Find the assigned phone number label for the success screen
            const assignedPhone = phoneNumberId
                ? phoneNumbers.find(p => p.id === phoneNumberId)
                : undefined;

            clearDraft(agencyId);
            setCreatedAgent({
                ...data,
                phone_number: assignedPhone?.nickname || assignedPhone?.phone_number,
            });

            return data;
        } catch (err) {
            const errorMsg = err instanceof Error ? err.message : 'Failed to create agent';
            setError(errorMsg);
            throw err;
        } finally {
            setIsCreating(false);
        }
    }, [isCreating, phoneNumbers, agencyId]);

    const handleCreateAgent = useCallback(async (clientId?: string, phoneNumberId?: string) => {
        if (needsProvider) {
            setPendingCreate({ clientId, phoneNumberId });
            return;
        }
        return createAgent(draftRef.current, clientId, phoneNumberId);
    }, [needsProvider, createAgent]);

    /** They connected a voice account from the dialog: match a voice, then create the agent. */
    const handleConnected = useCallback(async (provider: VoiceProvider) => {
        setAvailableProviders([provider]);
        setNeedsProvider(false);

        const connected: AgentDraft = { ...draftRef.current, provider, voiceId: '', voiceName: '', ...defaultModelsFor(provider) };
        setDraft(connected);
        const voice = provider === 'bland' ? undefined : await fetchAndMatchVoices(lastVoiceCharacteristicsRef.current ?? {}, provider);
        const ready = voice ? { ...connected, voiceId: voice.voice_id, voiceName: voice.name } : connected;
        setDraft(ready);

        try {
            await createAgent(ready, pendingCreate?.clientId, pendingCreate?.phoneNumberId);
        } catch {
            // The account is connected, so they carry on in the builder, where the error shows
        }
        setPendingCreate(null);
    }, [createAgent, fetchAndMatchVoices, pendingCreate]);

    // On arrival: bring back an unsaved agent, or build what they described on the homepage.
    // Deferred so a remount (React runs effects twice in development) cannot send it twice.
    const arrivalRef = useRef(() => {});
    useEffect(() => {
        arrivalRef.current = () => {
            const saved = loadDraft(agencyId);
            if (saved) {
                const provider = initialProviders[0] ?? saved.draft.provider;
                setMessages(saved.messages);
                setDraft({ ...saved.draft, provider, voiceId: '', voiceName: '', ...defaultModelsFor(provider) });
                setWasRestored(true);
                lastVoiceCharacteristicsRef.current = saved.voice;
                // They connected an account elsewhere in the meantime
                if (!initiallyNeedsProvider) void fetchAndMatchVoices(saved.voice ?? {}, provider);
            } else if (initialPrompt) {
                void handleSendMessage(initialPrompt).then((ok) => {
                    if (ok) return loadClient().then((supabase) => supabase.auth.updateUser({ data: { builder_prompt: null } }));
                }).catch(() => { /* worst case, it is offered again next time */ });
            }
        };
    });
    useEffect(() => {
        const timer = setTimeout(() => arrivalRef.current(), 0);
        return () => clearTimeout(timer);
    }, []);

    // Getting a voice account means leaving this page, so keep the unsaved agent meanwhile
    useEffect(() => {
        if (needsProvider && !isStreaming && draft.systemPrompt) {
            storeDraft(agencyId, { draft, messages, voice: lastVoiceCharacteristicsRef.current });
        }
    }, [needsProvider, isStreaming, draft, messages, agencyId]);

    const handleStartOver = useCallback(() => {
        clearDraft(agencyId);
        window.location.reload();
    }, [agencyId]);

    // Voice is required for all providers except Bland (which uses pathway-level voices)
    const isReadyToCreate = !!(draft.name && draft.systemPrompt && (draft.voiceId || draft.provider === 'bland' || needsProvider));

    return (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
            {/* Chat Panel: fixed height on mobile so input stays visible, with the top of the preview below it */}
            <div className={`flex flex-col shrink-0 lg:shrink min-w-0 ${
                draft.systemPrompt ? 'h-[calc(100dvh-15rem)]' : 'h-[calc(100dvh-11rem)]'
            } lg:h-auto lg:flex-1 lg:max-w-[55%] border-b lg:border-b-0 lg:border-r border-border`}>
                <AgentBuilderChat
                    messages={messages}
                    isStreaming={isStreaming}
                    onSendMessage={handleSendMessage}
                    voiceRecommendations={voiceRecommendations}
                    selectedVoiceId={draft.voiceId}
                    onVoiceSelect={handleVoiceSelect}
                    error={error}
                />
            </div>

            {/* Preview Panel — hidden on mobile until agent draft has content */}
            <div className={`shrink-0 lg:shrink lg:flex-1 flex flex-col min-w-0 min-h-[400px] lg:min-h-0 bg-slate-50 dark:bg-slate-950 ${
                !draft.systemPrompt ? 'hidden lg:flex' : ''
            }`}>
                <AgentBuilderPreview
                    draft={draft}
                    onDraftUpdate={handleDraftUpdate}
                    onCreateAgent={handleCreateAgent}
                    isCreating={isCreating}
                    isReady={isReadyToCreate}
                    clients={clients}
                    phoneNumbers={phoneNumbers}
                    context={context}
                    availableTemplates={availableTemplates}
                    availableProviders={availableProviders}
                    createdAgent={createdAgent}
                    needsProvider={needsProvider}
                    onStartOver={wasRestored ? handleStartOver : undefined}
                />
            </div>

            <ConnectProviderDialog
                open={pendingCreate !== null}
                onOpenChange={(open) => { if (!open) setPendingCreate(null); }}
                agentName={draft.name}
                onConnected={handleConnected}
            />
        </div>
    );
}
