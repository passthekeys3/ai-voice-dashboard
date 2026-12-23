/**
 * Vapi API Client
 * https://docs.vapi.ai/api-reference/
 */

import { vapiModelProvider } from '@/lib/constants/config';
import { fetchWithRetry } from '@/lib/retry';

const VAPI_BASE_URL = 'https://api.vapi.ai';

export interface VapiMessage {
    role: string;
    content: string;
}

export interface VapiServer {
    url?: string;
    timeoutSeconds?: number;
    headers?: Record<string, string>;
}

export interface VapiAssistant {
    id: string;
    orgId: string;
    name: string;
    voice?: {
        provider: string;
        voiceId: string;
        /** Vapi's own voices only: 2 is the newer version */
        version?: number | string;
        speed?: number;
        stability?: number;
    };
    model?: {
        provider: string;
        model: string;
        /** @deprecated Removed from Vapi's API; may still appear on old assistants. Write `messages` instead. */
        systemPrompt?: string;
        messages?: VapiMessage[];
        temperature?: number;
    };
    transcriber?: {
        provider: string;
        model?: string;
        language?: string;
        /** Used by some transcribers instead of language; empty means automatic */
        languages?: string[];
        fallbackPlan?: unknown;
    };
    firstMessage?: string;
    firstMessageMode?: string;
    /** Webhook target (replaces the removed top-level `serverUrl`) */
    server?: VapiServer;
    metadata?: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

export interface VapiCall {
    id: string;
    orgId: string;
    assistantId: string;
    type: 'inboundPhoneCall' | 'outboundPhoneCall' | 'webCall';
    status: 'queued' | 'ringing' | 'in-progress' | 'forwarding' | 'ended';
    endedReason?: string;
    startedAt?: string;
    endedAt?: string;
    transcript?: string;
    messages?: Array<{
        role: 'assistant' | 'user' | 'system' | 'tool_call' | 'tool_result';
        message?: string;
        time: number;
    }>;
    recordingUrl?: string;
    stereoRecordingUrl?: string;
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
    customer?: {
        number?: string;
    };
    phoneNumber?: {
        number?: string;
    };
    analysis?: {
        summary?: string;
        successEvaluation?: string;
    };
    metadata?: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

export interface VapiListCallsParams {
    assistantId?: string;
    limit?: number;
    createdAtGt?: string;
    createdAtLt?: string;
    createdAtGe?: string;
    createdAtLe?: string;
}

async function vapiFetch<T>(
    apiKey: string,
    path: string,
    options: RequestInit = {}
): Promise<T> {
    const response = await fetchWithRetry(
        `${VAPI_BASE_URL}${path}`,
        {
            ...options,
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                ...options.headers,
            },
        },
        { onRetry: (attempt, _err, delay) => console.warn(`Vapi ${path} retry #${attempt} in ${delay}ms`) },
    );

    if (!response.ok) {
        console.error(`Vapi API error [${response.status}] ${path}`);
        throw new Error(`Vapi API error: ${response.status}`);
    }

    return response.json();
}

export async function listVapiAssistants(apiKey: string): Promise<VapiAssistant[]> {
    return vapiFetch<VapiAssistant[]>(apiKey, '/assistant');
}

export async function getVapiAssistant(
    apiKey: string,
    assistantId: string
): Promise<VapiAssistant> {
    return vapiFetch<VapiAssistant>(apiKey, `/assistant/${encodeURIComponent(assistantId)}`);
}

export async function createVapiAssistant(
    apiKey: string,
    config: {
        name: string;
        voice?: VapiAssistant['voice'];
        model?: VapiAssistant['model'];
        transcriber?: VapiAssistant['transcriber'];
        firstMessage?: string;
        server?: VapiServer;
    }
): Promise<VapiAssistant> {
    return vapiFetch<VapiAssistant>(apiKey, '/assistant', {
        method: 'POST',
        body: JSON.stringify(config),
    });
}

/** Extract the system prompt from a Vapi assistant model, supporting both formats */
export function extractVapiSystemPrompt(model?: VapiAssistant['model']): string {
    if (!model) return '';
    // Prefer messages array (newer format takes precedence in Vapi API)
    if (model.messages && model.messages.length > 0) {
        const systemMsg = model.messages.find(m => m.role === 'system');
        if (systemMsg?.content) return systemMsg.content;
    }
    // Fall back to legacy systemPrompt field
    return model.systemPrompt || '';
}

/**
 * Messages array with the system prompt set, keeping any non-system messages.
 * Vapi removed the legacy `model.systemPrompt` field, so every prompt write goes here.
 */
export function withVapiSystemPrompt(messages: VapiMessage[] | undefined, prompt: string): VapiMessage[] {
    const rest = (messages || []).filter(m => m.role !== 'system');
    return [{ role: 'system', content: prompt }, ...rest];
}

/** Model settings every provider we offer accepts (Vapi's own model takes no maxTokens) */
const SHARED_MODEL_FIELDS = [
    'emotionRecognitionEnabled', 'knowledgeBase', 'numFastTurns', 'skillIds', 'skillRefs',
    'temperature', 'toolIds', 'toolRefs', 'tools',
];

/**
 * An assistant's model settings with a new model and messages. Vapi replaces the whole model object
 * on update, so anything left out (tools, knowledge base, token limit) would be deleted.
 */
export function withVapiModel(
    current: VapiAssistant['model'],
    model: string,
    messages: VapiMessage[],
): NonNullable<VapiAssistant['model']> {
    // The model's own provider when it isn't changing: it may be one we don't offer (Groq, xAI)
    const provider = current?.model === model ? current.provider : vapiModelProvider(model);
    const kept = Object.fromEntries(Object.entries(current ?? {}).filter(([key]) =>
        key !== 'systemPrompt' && (provider === current?.provider || SHARED_MODEL_FIELDS.includes(key)
            || (key === 'maxTokens' && provider !== 'vapi'))));
    return { ...kept, provider, model, messages };
}

export async function updateVapiAssistant(
    apiKey: string,
    assistantId: string,
    config: Partial<{
        name: string;
        voice: VapiAssistant['voice'];
        model: VapiAssistant['model'];
        transcriber: VapiAssistant['transcriber'];
        firstMessage: string;
        server: VapiServer;
    }>
): Promise<VapiAssistant> {
    return vapiFetch<VapiAssistant>(apiKey, `/assistant/${encodeURIComponent(assistantId)}`, {
        method: 'PATCH',
        body: JSON.stringify(config),
    });
}

export async function deleteVapiAssistant(
    apiKey: string,
    assistantId: string
): Promise<void> {
    await vapiFetch<void>(apiKey, `/assistant/${encodeURIComponent(assistantId)}`, {
        method: 'DELETE',
    });
}

export async function listVapiCalls(
    apiKey: string,
    params?: VapiListCallsParams
): Promise<VapiCall[]> {
    const searchParams = new URLSearchParams();
    if (params?.assistantId) searchParams.set('assistantId', params.assistantId);
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    if (params?.createdAtGt) searchParams.set('createdAtGt', params.createdAtGt);
    if (params?.createdAtLt) searchParams.set('createdAtLt', params.createdAtLt);

    const queryString = searchParams.toString();
    const path = queryString ? `/call?${queryString}` : '/call';

    return vapiFetch<VapiCall[]>(apiKey, path);
}

export async function getVapiCall(
    apiKey: string,
    callId: string
): Promise<VapiCall> {
    return vapiFetch<VapiCall>(apiKey, `/call/${encodeURIComponent(callId)}`);
}

// Phone Number types and functions
export interface VapiPhoneNumber {
    id: string;
    orgId: string;
    number: string;
    provider: 'twilio' | 'vonage' | 'vapi';
    assistantId?: string;
    squadId?: string;
    server?: VapiServer;
    createdAt: string;
    updatedAt: string;
}

export async function listVapiPhoneNumbers(apiKey: string): Promise<VapiPhoneNumber[]> {
    return vapiFetch<VapiPhoneNumber[]>(apiKey, '/phone-number');
}

export async function getVapiPhoneNumber(
    apiKey: string,
    phoneNumberId: string
): Promise<VapiPhoneNumber> {
    return vapiFetch<VapiPhoneNumber>(apiKey, `/phone-number/${encodeURIComponent(phoneNumberId)}`);
}

export async function deleteVapiPhoneNumber(apiKey: string, phoneNumberId: string): Promise<void> {
    await vapiFetch(apiKey, `/phone-number/${encodeURIComponent(phoneNumberId)}`, { method: 'DELETE' });
}

export async function updateVapiPhoneNumber(
    apiKey: string,
    phoneNumberId: string,
    config: Partial<{
        assistantId: string | null;
        squadId: string | null;
        server: VapiServer;
    }>
): Promise<VapiPhoneNumber> {
    return vapiFetch<VapiPhoneNumber>(apiKey, `/phone-number/${encodeURIComponent(phoneNumberId)}`, {
        method: 'PATCH',
        body: JSON.stringify(config),
    });
}

/**
 * Replace the assistant's live booking tools (model.tools entries named
 * check_availability / book_appointment), keeping every other tool. Pass an
 * empty list to remove them. Vapi replaces the whole model on PATCH, so the
 * current model is sent back with only tools changed.
 */
export async function setVapiBookingTools(
    apiKey: string,
    assistantId: string,
    tools: Record<string, unknown>[],
    bookingToolNames: readonly string[],
): Promise<void> {
    const assistant = await getVapiAssistant(apiKey, assistantId);
    const model = (assistant.model || {}) as Record<string, unknown> & { tools?: Array<Record<string, unknown>> };
    const kept = (model.tools || []).filter(t => {
        const name = (t.function as { name?: string } | undefined)?.name;
        return !name || !bookingToolNames.includes(name);
    });
    await updateVapiAssistant(apiKey, assistantId, {
        model: { ...model, tools: [...kept, ...tools] } as unknown as VapiAssistant['model'],
    });
}
