/**
 * Retell AI API Client
 * https://docs.retellai.com/api-references/
 */

import { fetchWithRetry } from '@/lib/retry';
import { isRetellS2SModel } from '@/lib/constants/config';

const RETELL_BASE_URL = 'https://api.retellai.com';
const RETELL_API_TIMEOUT = 15_000;

export interface RetellAgent {
    agent_id: string;
    agent_name: string;
    voice_id: string;
    voice_model?: string;
    llm_websocket_url?: string;
    webhook_url?: string;
    /** A list when the agent speaks several */
    language?: string | string[];
    ambient_sound?: string;
    responsiveness?: number;
    interruption_sensitivity?: number;
    response_engine?: {
        type: string;
        llm_id?: string;
        conversation_flow_id?: string;
        version?: number;
    };
    llm_id?: string;
    webhook_events?: string[];
    is_published?: boolean;
    version?: number;
    enable_safety_guardrails?: boolean;
    safety_guardrails_categories?: string[];
    created_at: string;
    last_modification_timestamp: number;
}

/** Required webhook events for live transcript + transfer tracking */
export const REQUIRED_WEBHOOK_EVENTS = [
    'call_started', 'call_ended', 'call_analyzed', 'transcript_updated',
    'transfer_started', 'transfer_bridged', 'transfer_cancelled', 'transfer_ended',
];

export interface RetellLLM {
    llm_id: string;
    model?: string | null;
    /** Speech-to-speech model; set instead of `model`, never both */
    s2s_model?: string | null;
    general_prompt?: string;
    begin_message?: string;
    inbound_dynamic_variables_webhook_url?: string;
    general_tools?: unknown[];
    states?: unknown[];
    knowledge_base_ids?: string[];
}

export interface RetellCall {
    call_id: string;
    agent_id: string;
    call_type: 'web_call' | 'phone_call';
    call_status: 'registered' | 'ongoing' | 'ended' | 'error';
    start_timestamp: number;
    end_timestamp?: number;
    transcript?: string;
    transcript_object?: Array<{
        role: string;
        content: string;
        words?: Array<{ word: string; start: number; end: number }>;
    }>;
    recording_url?: string;
    public_log_url?: string;
    from_number?: string;
    to_number?: string;
    direction?: 'inbound' | 'outbound';
    metadata?: Record<string, unknown>;
    call_analysis?: {
        call_summary?: string;
        user_sentiment?: string;
        agent_sentiment?: string;
        custom_analysis_data?: Record<string, unknown>;
    };
    call_cost?: {
        combined_cost?: number; // in cents
        product_costs?: Array<{ product: string; cost: number; unit_price?: number }>;
        total_duration_seconds?: number;
    };
    disconnection_reason?: string;
}

export interface RetellListCallsParams {
    filter_criteria?: {
        agent_id?: string[];
        call_status?: string[];
        call_type?: string[];
        start_timestamp?: { lower_threshold?: number; upper_threshold?: number };
        end_timestamp?: { lower_threshold?: number; upper_threshold?: number };
    };
    sort_order?: 'ascending' | 'descending';
    limit?: number;
    pagination_key?: string;
}

async function retellFetch<T>(
    apiKey: string,
    path: string,
    options: RequestInit = {},
    // Set for calls that return nothing, where a successful reply may have an empty body
    { allowEmptyBody = false }: { allowEmptyBody?: boolean } = {}
): Promise<T> {
    const response = await fetchWithRetry(
        `${RETELL_BASE_URL}${path}`,
        {
            ...options,
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
                ...options.headers,
            },
        },
        { onRetry: (attempt, _err, delay) => console.warn(`Retell ${path} retry #${attempt} in ${delay}ms`) },
    );

    if (!response.ok) {
        console.error(`Retell API error [${response.status}] ${path}`);
        throw new Error(`Retell API error: ${response.status}`);
    }

    // Some endpoints (publish-agent, delete-agent) return non-JSON responses.
    // Layer 1: Check content-type header — non-JSON is expected for void-return endpoints
    const contentType = response.headers.get('content-type');
    if (!contentType?.includes('application/json')) {
        return undefined as unknown as T;
    }

    // Layer 2: Parse JSON body — throw on invalid JSON (indicates a server-side issue)
    try {
        const text = await response.text();
        if (!text && allowEmptyBody) return undefined as unknown as T;
        return JSON.parse(text) as T;
    } catch {
        throw new Error(`Retell API returned invalid JSON for ${path}`);
    }
}

// ─── Paginated list endpoints ─────────────────────────────────────────────
// Retell removed GET /list-agents (07/31/2026), POST /v2/list-calls and
// GET /list-phone-numbers (06/15/2026). Their replacements return
// { items, pagination_key, has_more } instead of a bare array.
// https://docs.retellai.com/deprecation-notice/overview

export interface RetellPage<T> {
    items: T[];
    pagination_key?: string | null;
    has_more?: boolean;
}

/** Most pages read from one list endpoint per sync (guards against a runaway cursor). */
export const MAX_LIST_PAGES = 20;
/** Parallel per-item detail requests (get-agent / get-call). */
const DETAIL_CONCURRENCY = 5;

/** Accept the paginated shape, or a bare array if Retell ever returns one. */
export function pageItems<T>(page: RetellPage<T> | T[] | null | undefined): { items: T[]; next?: string } {
    if (!page) return { items: [] };
    if (Array.isArray(page)) return { items: page };
    const items = Array.isArray(page.items) ? page.items : [];
    const next = page.has_more && page.pagination_key ? page.pagination_key : undefined;
    return { items, next };
}

async function collectPages<T>(
    fetchPage: (paginationKey?: string) => Promise<RetellPage<T> | T[]>,
    maxItems = Infinity,
): Promise<T[]> {
    const all: T[] = [];
    let key: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
        const { items, next } = pageItems(await fetchPage(key));
        all.push(...items);
        if (!next || all.length >= maxItems) break;
        key = next;
    }
    return all.slice(0, maxItems);
}

/** Map with a small concurrency limit; failed items are reported as undefined. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<(R | undefined)[]> {
    const out: (R | undefined)[] = new Array(items.length);
    let next = 0;
    let firstError: unknown;
    let failures = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            try {
                out[i] = await fn(items[i]);
            } catch (err) {
                failures++;
                if (firstError === undefined) firstError = err;
                out[i] = undefined;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    // Every request failed: surface the error (e.g. a bad key) instead of an empty list
    if (items.length > 0 && failures === items.length) throw firstError;
    return out;
}

export interface RetellAgentSummary {
    agent_id: string;
    agent_name?: string;
    channel?: 'voice' | 'chat' | string;
    is_suspended?: boolean;
    user_modified_timestamp?: number;
}

/** POST /v2/list-agents: voice agents only (chat agents are not voice agents). */
export async function listRetellAgentSummaries(apiKey: string): Promise<RetellAgentSummary[]> {
    const all = await collectPages<RetellAgentSummary>((paginationKey) => {
        const qs = new URLSearchParams({ limit: '1000' });
        if (paginationKey) qs.set('pagination_key', paginationKey);
        return retellFetch<RetellPage<RetellAgentSummary>>(apiKey, `/v2/list-agents?${qs.toString()}`, {
            method: 'POST',
            body: JSON.stringify({}),
        });
    });
    return all.filter((a) => a && a.agent_id && (a.channel === undefined || a.channel === 'voice'));
}

/**
 * Full configs of all voice agents. The list endpoint returns summaries only,
 * so each agent is read with GET /get-agent.
 */
export async function listRetellAgents(apiKey: string): Promise<RetellAgent[]> {
    const summaries = await listRetellAgentSummaries(apiKey);
    const agents = await mapLimited(summaries, DETAIL_CONCURRENCY, (s) => getRetellAgent(apiKey, s.agent_id));
    return agents.filter((a): a is RetellAgent => !!a);
}

export async function getRetellAgent(
    apiKey: string,
    agentId: string,
    version?: number | 'latest' | 'latest_published'
): Promise<RetellAgent> {
    const query = version === undefined ? '' : `?version=${version}`;
    return retellFetch<RetellAgent>(apiKey, `/get-agent/${encodeURIComponent(agentId)}${query}`);
}

export async function createRetellAgent(
    apiKey: string,
    config: {
        agent_name: string;
        voice_id: string;
        voice_model?: string;
        llm_websocket_url?: string;
        webhook_url?: string;
        language?: string;
        webhook_events?: string[];
    }
): Promise<RetellAgent> {
    return retellFetch<RetellAgent>(apiKey, '/create-agent', {
        method: 'POST',
        body: JSON.stringify(config),
    });
}

export async function updateRetellAgent(
    apiKey: string,
    agentId: string,
    config: Partial<{
        agent_name: string;
        voice_id: string;
        voice_model: string;
        llm_websocket_url: string;
        webhook_url: string | null;
        language: string;
        webhook_events: string[];
        enable_safety_guardrails: boolean;
        safety_guardrails_categories: string[];
    }>
): Promise<RetellAgent> {
    return retellFetch<RetellAgent>(apiKey, `/update-agent/${encodeURIComponent(agentId)}`, {
        method: 'PATCH',
        body: JSON.stringify(config),
    });
}

/**
 * Publish the agent's latest draft so live calls use it.
 *
 * Retell removed POST /publish-agent/{agent_id} (Jul 20, 2026). The current
 * endpoint, POST /publish-agent-version/{agent_id}, publishes a given draft
 * version, so we read the latest version first and do nothing when it is
 * already published. Returns true when a version was published.
 */
export async function publishRetellAgent(
    apiKey: string,
    agentId: string
): Promise<boolean> {
    const latest = await getRetellAgent(apiKey, agentId);
    if (latest.is_published === true) return false;
    if (typeof latest.version !== 'number') {
        throw new Error('Retell publish-agent-version failed: latest version unknown');
    }
    await retellFetch<unknown>(apiKey, `/publish-agent-version/${encodeURIComponent(agentId)}`, {
        method: 'POST',
        body: JSON.stringify({ version: latest.version }),
    }, { allowEmptyBody: true });
    return true;
}

/**
 * Make sure the agent's latest version is an editable draft and return it.
 *
 * Retell treats a published version as read-only: update-agent and
 * update-retell-llm answer 422 ("Cannot find requested asset under given api
 * key") when the latest version is published. When it is, create a new draft
 * from it with POST /create-agent-version/{agent_id}, which also drafts the
 * agent's Retell LLM under the same version number. A draft that already
 * exists is returned as is, so an agency's unpublished edits are kept.
 */
export async function ensureRetellDraft(
    apiKey: string,
    agentId: string,
    latest?: RetellAgent,
): Promise<RetellAgent> {
    const current = latest ?? await getRetellAgent(apiKey, agentId);
    if (current.is_published !== true) return current;
    if (typeof current.version !== 'number') {
        throw new Error('Retell create-agent-version failed: latest version unknown');
    }
    return retellFetch<RetellAgent>(apiKey, `/create-agent-version/${encodeURIComponent(agentId)}`, {
        method: 'POST',
        body: JSON.stringify({ base_version: current.version }),
    });
}

/** True when the agent already asks Retell for every event the app needs. */
export function hasRequiredWebhookEvents(agent: Pick<RetellAgent, 'webhook_events'>): boolean {
    const events = agent.webhook_events ?? [];
    return REQUIRED_WEBHOOK_EVENTS.every(e => events.includes(e));
}

/**
 * Ensure an agent has the required webhook_events configured.
 *
 * Phone calls use the account-level webhook (set in the Retell dashboard),
 * so we only set webhook_events on the agent, never webhook_url.
 *
 * Every update-agent + publish-agent pair creates a new agent version in
 * Retell, and this runs on every sync (dashboard visits and the nightly
 * cron). So it changes nothing when the agent already has the events, and
 * it only publishes when the latest version was already published, so an
 * agency's unpublished draft edits are never pushed live by a sync.
 *
 * Returns true only when the agent was changed.
 */
export async function ensureAgentWebhookConfig(
    apiKey: string,
    agent: RetellAgent
): Promise<boolean> {
    if (hasRequiredWebhookEvents(agent)) return false;

    // Keep any events the agency added itself; add the ones we need.
    const events = Array.from(new Set([...(agent.webhook_events ?? []), ...REQUIRED_WEBHOOK_EVENTS]));
    // A published version can't be edited; start a draft from it first
    await ensureRetellDraft(apiKey, agent.agent_id, agent);
    await updateRetellAgent(apiKey, agent.agent_id, { webhook_events: events });

    if (agent.is_published !== true) {
        console.info(
            `Retell agent ${agent.agent_id} has unpublished draft changes; added webhook events to the draft without publishing`
        );
        return true;
    }

    try {
        await publishRetellAgent(apiKey, agent.agent_id);
    } catch (err) {
        // Publish is best-effort; the draft config is still correct
        console.warn('Retell publish-agent failed (non-fatal):', err instanceof Error ? err.message : 'Unknown error');
    }

    return true;
}

/**
 * Add (attach=true) or remove a knowledge base on the agent's Retell LLM, then
 * publish once so live calls use it. Returns false when the agent has no
 * Retell LLM or nothing needed to change.
 */
export async function setRetellAgentKnowledgeBase(
    apiKey: string,
    agentId: string,
    kbId: string,
    attach: boolean,
): Promise<boolean> {
    const agent = await getRetellAgent(apiKey, agentId);
    const llmId = agent.response_engine?.llm_id || agent.llm_id;
    if (!llmId) return false;
    const llm = await getRetellLLM(apiKey, llmId);
    const current = llm.knowledge_base_ids || [];
    const next = attach
        ? (current.includes(kbId) ? current : [...current, kbId])
        : current.filter(id => id !== kbId);
    if (next.length === current.length) return false;
    await ensureRetellDraft(apiKey, agentId, agent);
    await updateRetellLLM(apiKey, llmId, { knowledge_base_ids: next });
    try {
        await publishRetellAgent(apiKey, agentId);
    } catch (err) {
        console.warn('Retell publish after knowledge base change failed (non-fatal):', err instanceof Error ? err.message : 'Unknown error');
    }
    return true;
}

/**
 * Replace the agent's live booking tools on its Retell LLM (general_tools
 * named check_availability / book_appointment), keeping every other tool,
 * then publish once. Pass an empty list to remove them. Returns false when
 * the agent has no Retell LLM (e.g. a conversation flow agent).
 */
export async function setRetellBookingTools(
    apiKey: string,
    agentId: string,
    tools: Record<string, unknown>[],
    bookingToolNames: readonly string[],
): Promise<boolean> {
    const agent = await getRetellAgent(apiKey, agentId);
    const llmId = agent.response_engine?.llm_id || agent.llm_id;
    if (!llmId) return false;
    const llm = await getRetellLLM(apiKey, llmId);
    const kept = ((llm.general_tools || []) as Array<Record<string, unknown>>)
        .filter(t => typeof t.name !== 'string' || !bookingToolNames.includes(t.name));
    await ensureRetellDraft(apiKey, agentId, agent);
    await updateRetellLLM(apiKey, llmId, { general_tools: [...kept, ...tools] });
    try {
        await publishRetellAgent(apiKey, agentId);
    } catch (err) {
        console.warn('Retell publish after booking tools change failed (non-fatal):', err instanceof Error ? err.message : 'Unknown error');
    }
    return true;
}

/** Version summaries only (no webhook or voice config); load one with getRetellAgent. */
export async function getRetellAgentVersions(
    apiKey: string,
    agentId: string
): Promise<RetellAgent[]> {
    // GET /get-agent-versions was deprecated Sep 15, 2026 in favour of /list-agent-versions
    const raw = await retellFetch<unknown>(apiKey, `/list-agent-versions/${encodeURIComponent(agentId)}`);
    return pageItems<RetellAgent>(raw as RetellPage<RetellAgent> | RetellAgent[]).items;
}

export async function deleteRetellAgent(
    apiKey: string,
    agentId: string
): Promise<void> {
    await retellFetch<void>(apiKey, `/delete-agent/${encodeURIComponent(agentId)}`, {
        method: 'DELETE',
    }, { allowEmptyBody: true });
}

/** Translate our filter shape into POST /v3/list-calls typed filters. */
export function toV3CallFilter(f: RetellListCallsParams['filter_criteria']): Record<string, unknown> | undefined {
    if (!f) return undefined;
    const out: Record<string, unknown> = {};
    if (f.agent_id?.length) out.agent = f.agent_id.map((agent_id) => ({ agent_id }));
    if (f.call_status?.length) out.call_status = { type: 'enum', op: 'in', value: f.call_status };
    if (f.call_type?.length) out.call_type = { type: 'enum', op: 'in', value: f.call_type };
    for (const key of ['start_timestamp', 'end_timestamp'] as const) {
        const t = f[key];
        if (t && (t.lower_threshold !== undefined || t.upper_threshold !== undefined)) {
            out[key] = { type: 'range', op: 'bt', value: [t.lower_threshold ?? 0, t.upper_threshold ?? Date.now()] };
        }
    }
    return Object.keys(out).length ? out : undefined;
}

/**
 * List calls with POST /v3/list-calls. v3 leaves out transcripts and recordings,
 * so ended calls are read in full with GET /v2/get-call unless `summaryOnly`.
 */
export async function listRetellCalls(
    apiKey: string,
    params?: RetellListCallsParams,
    options: { summaryOnly?: boolean } = {},
): Promise<RetellCall[]> {
    const limit = Math.min(Math.max(params?.limit ?? 50, 1), 1000);
    const filter = toV3CallFilter(params?.filter_criteria);
    const calls = await collectPages<RetellCall>((paginationKey) => retellFetch<RetellPage<RetellCall>>(apiKey, '/v3/list-calls', {
        method: 'POST',
        body: JSON.stringify({
            ...(filter ? { filter_criteria: filter } : {}),
            sort_order: params?.sort_order ?? 'descending',
            limit,
            ...(paginationKey ? { pagination_key: paginationKey } : {}),
        }),
    }), limit);

    if (options.summaryOnly) return calls;

    const detailed = await mapLimited(calls, DETAIL_CONCURRENCY, async (call) => (
        call.call_status === 'ended' ? getRetellCall(apiKey, call.call_id) : call
    )).catch(() => calls);
    return calls.map((call, i) => (detailed[i] ? { ...call, ...detailed[i] } : call));
}

export interface RetellPhoneNumber {
    phone_number: string;
    phone_number_id?: string;
    phone_number_pretty?: string;
    /** `custom` means it was brought from the user's own carrier */
    phone_number_type?: 'retell-twilio' | 'retell-telnyx' | 'retell-bandwidth' | 'custom';
    nickname?: string;
    inbound_agents?: { agent_id: string; weight?: number }[];
    outbound_agents?: { agent_id: string; weight?: number }[];
    inbound_agent_id?: string;
    outbound_agent_id?: string;
}

/** GET /v2/list-phone-numbers (paginated). */
export async function listRetellPhoneNumbers(apiKey: string): Promise<RetellPhoneNumber[]> {
    return collectPages<RetellPhoneNumber>((paginationKey) => retellFetch<RetellPage<RetellPhoneNumber>>(
        apiKey,
        paginationKey
            ? `/v2/list-phone-numbers?${new URLSearchParams({ pagination_key: paginationKey }).toString()}`
            : '/v2/list-phone-numbers',
    ));
}

/** Throws "Retell API error: 422" when this workspace doesn't have the number. */
export async function getRetellPhoneNumber(apiKey: string, phoneNumber: string): Promise<RetellPhoneNumber> {
    return retellFetch<RetellPhoneNumber>(apiKey, `/get-phone-number/${encodeURIComponent(phoneNumber)}`);
}

export async function deleteRetellPhoneNumber(apiKey: string, phoneNumber: string): Promise<void> {
    await retellFetch(apiKey, `/delete-phone-number/${encodeURIComponent(phoneNumber)}`, {
        method: 'DELETE',
    }, { allowEmptyBody: true });
}

export async function getRetellCall(
    apiKey: string,
    callId: string
): Promise<RetellCall> {
    return retellFetch<RetellCall>(apiKey, `/v2/get-call/${encodeURIComponent(callId)}`);
}

/** A flow agent's own model and prompt. Its steps are edited in Retell. */
export interface RetellConversationFlow {
    global_prompt?: string | null;
    model_config?: { type?: string; primary?: { model?: string } };
}

export async function getRetellConversationFlow(
    apiKey: string,
    flowId: string,
    version?: number | null,
): Promise<RetellConversationFlow> {
    const query = version === undefined || version === null ? '' : `?version=${version}`;
    return retellFetch<RetellConversationFlow>(apiKey, `/get-conversation-flow/${encodeURIComponent(flowId)}${query}`);
}

export async function getRetellLLM(
    apiKey: string,
    llmId: string
): Promise<RetellLLM> {
    return retellFetch<RetellLLM>(apiKey, `/get-retell-llm/${encodeURIComponent(llmId)}`);
}

export interface UpdateRetellLLMParams {
    general_prompt?: string;
    knowledge_base_ids?: string[];
    general_tools?: unknown[];
    begin_message?: string | null;
    model?: string | null;
    s2s_model?: string | null;
}

/**
 * Retell takes text LLMs in `model` and speech-to-speech models in `s2s_model`,
 * and rejects a request that sets both. Returns the pair with the unused one
 * nulled, so switching an agent between kinds clears the old field.
 */
export function retellModelFields(model: string): { model: string | null; s2s_model: string | null } {
    return isRetellS2SModel(model)
        ? { model: null, s2s_model: model }
        : { model, s2s_model: null };
}

/** The model an existing Retell LLM runs, whichever field it's stored in */
export function retellLLMModel(llm: Pick<RetellLLM, 'model' | 's2s_model'>): string {
    return llm.s2s_model || llm.model || '';
}

export async function updateRetellLLM(
    apiKey: string,
    llmId: string,
    params: UpdateRetellLLMParams
): Promise<RetellLLM> {
    return retellFetch<RetellLLM>(apiKey, `/update-retell-llm/${encodeURIComponent(llmId)}`, {
        method: 'PATCH',
        body: JSON.stringify(params),
    });
}

// ============================================
// KNOWLEDGE BASE TYPES & FUNCTIONS
// Uses form-data + native https to bypass Next.js fetch polyfill
// (Next.js's undici-based fetch mangles multipart/form-data)
// ============================================

import FormData from 'form-data';
import https from 'https';

export interface RetellKnowledgeBase {
    knowledge_base_id: string;
    knowledge_base_name: string;
    status: 'in_progress' | 'complete' | 'error';
    knowledge_base_sources?: RetellKBSource[];
    created_at?: number;
    last_refreshed_at?: number;
}

export interface RetellKBSource {
    source_id: string;
    source_type: 'file' | 'url' | 'text';
    source_name?: string;
    source_url?: string;
    content?: string;
    status?: 'in_progress' | 'complete' | 'error';
}

export interface CreateKnowledgeBaseParams {
    knowledge_base_name: string;
    knowledge_base_texts?: Array<{ title: string; text: string }>;
    knowledge_base_urls?: Array<{ url: string; enable_auto_refresh?: boolean }>;
}

export interface AddKBSourcesParams {
    knowledge_base_texts?: Array<{ title: string; text: string }>;
    knowledge_base_urls?: Array<{ url: string; enable_auto_refresh?: boolean }>;
}

function retellMultipartPost<T>(
    apiKey: string,
    path: string,
    form: FormData
): Promise<T> {
    return new Promise((resolve, reject) => {
        const req = https.request(
            `https://api.retellai.com${path}`,
            {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    ...form.getHeaders(),
                },
            },
            (res) => {
                let data = '';
                res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
                res.on('end', () => {
                    if (res.statusCode && res.statusCode >= 400) {
                        console.error(`Retell multipart API error [${res.statusCode}] ${path}`);
                        reject(new Error(`Retell API error: ${res.statusCode}`));
                        return;
                    }
                    try {
                        resolve(JSON.parse(data) as T);
                    } catch {
                        reject(new Error(`Invalid JSON response: ${data}`));
                    }
                });
            }
        );
        req.on('error', reject);
        form.pipe(req);
    });
}

export async function listRetellKnowledgeBases(
    apiKey: string
): Promise<RetellKnowledgeBase[]> {
    return retellFetch<RetellKnowledgeBase[]>(apiKey, '/list-knowledge-bases');
}

export async function getRetellKnowledgeBase(
    apiKey: string,
    kbId: string
): Promise<RetellKnowledgeBase> {
    return retellFetch<RetellKnowledgeBase>(apiKey, `/get-knowledge-base/${encodeURIComponent(kbId)}`);
}

export async function createRetellKnowledgeBase(
    apiKey: string,
    params: CreateKnowledgeBaseParams
): Promise<RetellKnowledgeBase> {
    const form = new FormData();
    form.append('knowledge_base_name', params.knowledge_base_name);
    if (params.knowledge_base_texts) {
        form.append('knowledge_base_texts', JSON.stringify(params.knowledge_base_texts));
    }
    if (params.knowledge_base_urls) {
        form.append('knowledge_base_urls', JSON.stringify(params.knowledge_base_urls.map(u => u.url)));
    }
    return retellMultipartPost<RetellKnowledgeBase>(apiKey, '/create-knowledge-base', form);
}

export async function deleteRetellKnowledgeBase(
    apiKey: string,
    kbId: string
): Promise<void> {
    await retellFetch(apiKey, `/delete-knowledge-base/${encodeURIComponent(kbId)}`, {
        method: 'DELETE',
    }, { allowEmptyBody: true });
}

export async function addRetellKBSources(
    apiKey: string,
    kbId: string,
    params: AddKBSourcesParams
): Promise<RetellKnowledgeBase> {
    const form = new FormData();
    if (params.knowledge_base_texts) {
        form.append('knowledge_base_texts', JSON.stringify(params.knowledge_base_texts));
    }
    if (params.knowledge_base_urls) {
        form.append('knowledge_base_urls', JSON.stringify(params.knowledge_base_urls.map(u => u.url)));
    }
    return retellMultipartPost<RetellKnowledgeBase>(apiKey, `/add-knowledge-base-sources/${encodeURIComponent(kbId)}`, form);
}

export async function deleteRetellKBSource(
    apiKey: string,
    kbId: string,
    sourceId: string
): Promise<void> {
    await retellFetch(apiKey, `/delete-knowledge-base-source/${encodeURIComponent(kbId)}/${encodeURIComponent(sourceId)}`, {
        method: 'DELETE',
    }, { allowEmptyBody: true });
}

// ============================================
// WEB CALLS
// ============================================

/** What the browser needs to join a Retell web call (v3) */
export interface RetellWebCallSession {
    call_id: string;
    access_token: string;
    transport?: string;
    ice_servers?: unknown[];
}

/**
 * Create a web call. POST /v2/create-web-call was shut down on Dec 3, 2026
 * (it now answers 400); /v3/create-web-call takes the same body and returns
 * the transport and ICE servers the browser SDK 3.x needs to join.
 */
export async function createRetellWebCall(apiKey: string, agentId: string): Promise<RetellWebCallSession> {
    const call = await retellFetch<RetellWebCallSession>(apiKey, '/v3/create-web-call', {
        method: 'POST',
        body: JSON.stringify({ agent_id: agentId }),
    });
    return {
        call_id: call.call_id,
        access_token: call.access_token,
        ...(call.transport ? { transport: call.transport } : {}),
        ...(Array.isArray(call.ice_servers) ? { ice_servers: call.ice_servers } : {}),
    };
}

/**
 * Retell takes `voice_model` only from the family that matches the voice's own
 * TTS provider: an ElevenLabs model (eleven_*) on a Cartesia, MiniMax or other
 * voice is rejected with 400 "Selected voice model ... is not supported for
 * this voice provider". Voice model IDs per family come from Retell's
 * create-agent `voice_model` enum.
 */
const RETELL_VOICE_MODEL_FAMILIES: Record<string, (model: string) => boolean> = {
    elevenlabs: (m) => m.startsWith('eleven_'),
    cartesia: (m) => m.startsWith('sonic-'),
    openai: (m) => m === 'tts-1' || m === 'gpt-4o-mini-tts',
    minimax: (m) => m.startsWith('speech-'),
    fish_audio: (m) => m === 's1' || /^s\d+(\.\d+)?-pro$/.test(m),
    inworld: (m) => m.startsWith('inworld-'),
};

/** Whether Retell accepts this voice model for a voice from this TTS provider. */
export function retellVoiceModelFits(voiceProvider: string | null | undefined, model: string): boolean {
    if (!voiceProvider) return false;
    const fits = RETELL_VOICE_MODEL_FAMILIES[voiceProvider];
    return !!fits && fits(model);
}

/** Voice ID prefixes Retell uses for its built-in voices, as a fallback when the lookup fails. */
const RETELL_VOICE_ID_PREFIXES: Array<[string, string]> = [
    ['11labs-', 'elevenlabs'],
    ['openai-', 'openai'],
    ['cartesia-', 'cartesia'],
    ['minimax-', 'minimax'],
    ['fish_audio-', 'fish_audio'],
    ['inworld-', 'inworld'],
];

/** TTS provider of a Retell voice (GET /get-voice), or null when it can't be told. */
export async function getRetellVoiceProvider(apiKey: string, voiceId: string): Promise<string | null> {
    try {
        const voice = await retellFetch<{ provider?: string }>(apiKey, `/get-voice/${encodeURIComponent(voiceId)}`);
        if (voice?.provider) return voice.provider;
    } catch {
        // fall through to the prefix check
    }
    const match = RETELL_VOICE_ID_PREFIXES.find(([prefix]) => voiceId.startsWith(prefix));
    return match ? match[1] : null;
}

/**
 * The voice_model to send to Retell for this voice: the requested model when it
 * fits the voice's provider, otherwise null so Retell uses that voice's default.
 */
export async function resolveRetellVoiceModel(
    apiKey: string,
    voiceId: string,
    requested: string | null | undefined,
): Promise<string | null> {
    if (!requested) return null;
    const voiceProvider = await getRetellVoiceProvider(apiKey, voiceId);
    return retellVoiceModelFits(voiceProvider, requested) ? requested : null;
}
