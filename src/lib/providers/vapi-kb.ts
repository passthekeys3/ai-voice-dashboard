/**
 * Vapi Knowledge Base API Client
 * https://docs.vapi.ai/knowledge-base
 *
 * Vapi removed its /knowledge-base endpoints (Sep 2025). A knowledge base is
 * now a "query" tool (POST /tool) whose knowledgeBases list the uploaded file
 * IDs, attached to an assistant through model.toolIds.
 *
 * We store the query tool's id as the agent's knowledge_base_id. A new KB has
 * no files yet, so it is stored as VAPI_KB_PENDING until the first file is
 * uploaded, when the tool is created and attached.
 */

import { fetchWithRetry } from '@/lib/retry';

const VAPI_BASE_URL = 'https://api.vapi.ai';

// ============================================
// TYPES
// ============================================

export interface VapiFile {
    id: string;
    orgId?: string;
    name: string;
    originalName?: string;
    status: 'processing' | 'done' | 'failed';
    bytes?: number;
    mimetype?: string;
    url?: string;
    createdAt: string;
    updatedAt?: string;
}

export interface VapiKnowledgeBase {
    id: string;
    orgId?: string;
    name?: string;
    provider: string;
    model?: string;
    description?: string;
    fileIds?: string[];
    createdAt?: string;
    updatedAt?: string;
}

/** Normalized KB shape for the dashboard */
export interface NormalizedVapiKB {
    id: string;
    name: string;
    status: 'in_progress' | 'complete' | 'error';
    model?: string;
    sources: Array<{
        source_id: string;
        source_type: 'file';
        source_name: string;
        status: string;
    }>;
}

// ============================================
// FETCH WRAPPER
// ============================================

async function vapiFetch<T>(
    apiKey: string,
    path: string,
    options: RequestInit = {},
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
        { onRetry: (attempt, _err, delay) => console.warn(`Vapi KB ${path} retry #${attempt} in ${delay}ms`) },
    );

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        console.error(`Vapi KB API error [${response.status}] ${path}: ${errText}`);
        throw new Error(`Vapi KB API error: ${response.status}`);
    }

    return response.json();
}

/**
 * Upload a file to Vapi via multipart/form-data.
 * Uses native fetch (not the JSON wrapper) since Content-Type must be multipart.
 */
async function vapiMultipartUpload<T>(
    apiKey: string,
    path: string,
    formData: FormData,
): Promise<T> {
    const response = await fetch(`${VAPI_BASE_URL}${path}`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            // Do NOT set Content-Type — fetch sets it with boundary for FormData
        },
        body: formData,
        signal: AbortSignal.timeout(30_000),
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        console.error(`Vapi upload error [${response.status}] ${path}: ${errText}`);
        throw new Error(`Vapi upload error: ${response.status}`);
    }

    return response.json();
}

// ============================================
// FILE OPERATIONS
// ============================================

export async function createVapiFile(
    apiKey: string,
    file: Blob,
    filename: string,
): Promise<VapiFile> {
    const form = new FormData();
    form.append('file', file, filename);
    return vapiMultipartUpload<VapiFile>(apiKey, '/file', form);
}

export async function listVapiFiles(apiKey: string): Promise<VapiFile[]> {
    return vapiFetch<VapiFile[]>(apiKey, '/file');
}

export async function deleteVapiFile(
    apiKey: string,
    fileId: string,
): Promise<void> {
    await vapiFetch(apiKey, `/file/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
    });
}

// ============================================
// KNOWLEDGE BASE OPERATIONS (query tool)
// ============================================

/** Marker for a Vapi KB that has no files yet, so no query tool exists */
export const VAPI_KB_PENDING = '__vapi_kb_pending__';

const QUERY_TOOL_NAME = 'search_knowledge_base';
const QUERY_TOOL_DESCRIPTION =
    "Look up facts from the business's own documents (services, prices, policies, hours, FAQs) before answering questions about them.";

interface VapiQueryTool {
    id: string;
    type: string;
    function?: { name?: string; description?: string };
    knowledgeBases?: Array<{ provider: string; name: string; model?: string; description?: string; fileIds?: string[] }>;
    createdAt?: string;
    updatedAt?: string;
}

/** Vapi knowledge base names: lowercase letters, digits and hyphens */
export function vapiKbName(name: string): string {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return slug || 'knowledge-base';
}

function toKnowledgeBase(tool: VapiQueryTool): VapiKnowledgeBase {
    const kb = tool.knowledgeBases?.[0];
    return {
        id: tool.id,
        name: kb?.name,
        provider: kb?.provider || 'google',
        model: kb?.model,
        description: kb?.description,
        fileIds: kb?.fileIds || [],
        createdAt: tool.createdAt,
        updatedAt: tool.updatedAt,
    };
}

export async function createVapiKnowledgeBase(
    apiKey: string,
    params: {
        name: string;
        description?: string;
        fileIds: string[];
    },
): Promise<VapiKnowledgeBase> {
    const tool = await vapiFetch<VapiQueryTool>(apiKey, '/tool', {
        method: 'POST',
        body: JSON.stringify({
            type: 'query',
            function: { name: QUERY_TOOL_NAME, description: QUERY_TOOL_DESCRIPTION },
            knowledgeBases: [{
                provider: 'google',
                name: vapiKbName(params.name),
                description: params.description || `Documents for ${params.name}`,
                fileIds: params.fileIds,
            }],
        }),
    });
    return toKnowledgeBase(tool);
}

export async function getVapiKnowledgeBase(
    apiKey: string,
    kbId: string,
): Promise<VapiKnowledgeBase> {
    const tool = await vapiFetch<VapiQueryTool>(apiKey, `/tool/${encodeURIComponent(kbId)}`);
    return toKnowledgeBase(tool);
}

export async function updateVapiKnowledgeBase(
    apiKey: string,
    kbId: string,
    params: { fileIds?: string[]; name?: string; description?: string },
): Promise<VapiKnowledgeBase> {
    const tool = await vapiFetch<VapiQueryTool>(apiKey, `/tool/${encodeURIComponent(kbId)}`);
    const current = tool.knowledgeBases?.[0] || { provider: 'google', name: 'knowledge-base' };
    const updated = await vapiFetch<VapiQueryTool>(apiKey, `/tool/${encodeURIComponent(kbId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
            knowledgeBases: [{
                ...current,
                ...(params.name !== undefined ? { name: vapiKbName(params.name) } : {}),
                ...(params.description !== undefined ? { description: params.description } : {}),
                ...(params.fileIds !== undefined ? { fileIds: params.fileIds } : {}),
            }],
        }),
    });
    return toKnowledgeBase(updated);
}

export async function deleteVapiKnowledgeBase(
    apiKey: string,
    kbId: string,
): Promise<void> {
    await vapiFetch(apiKey, `/tool/${encodeURIComponent(kbId)}`, {
        method: 'DELETE',
    });
}

/**
 * Add (attach=true) or remove the KB's query tool from an assistant's
 * model.toolIds. Vapi replaces the whole model object on PATCH, so the
 * current model is sent back with only toolIds changed. Returns false when
 * nothing needed to change.
 */
export async function setVapiAssistantKnowledgeBase(
    apiKey: string,
    assistantId: string,
    toolId: string,
    attach: boolean,
): Promise<boolean> {
    const assistant = await vapiFetch<{ model?: Record<string, unknown> & { toolIds?: string[] } }>(
        apiKey, `/assistant/${encodeURIComponent(assistantId)}`,
    );
    const model = assistant.model || {};
    const current = model.toolIds || [];
    const next = attach
        ? (current.includes(toolId) ? current : [...current, toolId])
        : current.filter(id => id !== toolId);
    if (next.length === current.length && next.every((id, i) => id === current[i])) return false;
    await vapiFetch(apiKey, `/assistant/${encodeURIComponent(assistantId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ model: { ...model, toolIds: next } }),
    });
    return true;
}

/** True when the error came from Vapi answering 404 (e.g. a KB made with the removed API) */
export function isVapiNotFound(err: unknown): boolean {
    return err instanceof Error && /error: 404$/.test(err.message);
}

// ============================================
// NORMALIZATION
// ============================================

/**
 * Fetch a Vapi KB and its files, returning a normalized shape that
 * matches the dashboard's common KB interface.
 */
export async function getVapiKBNormalized(
    apiKey: string,
    kbId: string,
): Promise<NormalizedVapiKB> {
    const kb = await getVapiKnowledgeBase(apiKey, kbId);

    // Fetch file details for each fileId
    const files: VapiFile[] = [];
    if (kb.fileIds && kb.fileIds.length > 0) {
        const allFiles = await listVapiFiles(apiKey);
        for (const fid of kb.fileIds) {
            const f = allFiles.find(af => af.id === fid);
            if (f) files.push(f);
        }
    }

    return {
        id: kb.id,
        name: kb.name || 'Knowledge Base',
        model: kb.model,
        status: files.some(f => f.status === 'processing') ? 'in_progress'
            : files.some(f => f.status === 'failed') ? 'error'
                : 'complete',
        sources: files.map(f => ({
            source_id: f.id,
            source_type: 'file' as const,
            source_name: f.originalName || f.name,
            status: f.status === 'done' ? 'complete' : f.status,
        })),
    };
}

// ============================================
// KNOWLEDGE SET UP IN VAPI
// ============================================

/** A knowledge base someone attached to the assistant in Vapi. We show it but don't change it. */
export interface AttachedVapiKB {
    name: string;
    /** Model that searches the files */
    model?: string;
    description?: string;
    /** What the agent's prompt calls it */
    tool_name?: string;
    files: { name: string; status: string }[];
}

/** Knowledge bases on the assistant, apart from the one this app manages. */
export async function listAttachedVapiKnowledge(
    apiKey: string,
    assistantId: string,
    ownToolId?: string,
): Promise<AttachedVapiKB[]> {
    const { model } = await vapiFetch<{
        model?: {
            tools?: VapiQueryTool[];
            toolIds?: string[];
            toolRefs?: { toolId: string }[];
            knowledgeBase?: { provider?: string };
        };
    }>(apiKey, `/assistant/${encodeURIComponent(assistantId)}`);

    const ids = new Set([...(model?.toolIds ?? []), ...(model?.toolRefs ?? []).map((ref) => ref.toolId)]);
    if (ownToolId) ids.delete(ownToolId);
    // The tool may have been deleted in Vapi since it was attached
    const saved = await Promise.all([...ids].slice(0, 25).map((id) =>
        vapiFetch<VapiQueryTool>(apiKey, `/tool/${encodeURIComponent(id)}`).catch(() => null)));
    const tools = [...saved, ...(model?.tools ?? [])].filter((tool): tool is VapiQueryTool => tool?.type === 'query');

    const wanted = new Set(tools.flatMap((tool) => (tool.knowledgeBases ?? []).flatMap((kb) => kb.fileIds ?? [])));
    const files = new Map((wanted.size > 0 ? await listVapiFiles(apiKey) : []).map((file) => [file.id, file]));

    const attached = tools.flatMap((tool) => (tool.knowledgeBases ?? []).map((kb) => ({
        name: kb.name,
        model: kb.model,
        description: kb.description,
        tool_name: tool.function?.name,
        files: (kb.fileIds ?? []).map((id) => {
            const file = files.get(id);
            return { name: file?.originalName || file?.name || 'File no longer in Vapi', status: file?.status ?? 'missing' };
        }),
    })));
    if (model?.knowledgeBase?.provider === 'custom-knowledge-base') {
        attached.push({ name: 'Custom knowledge server', model: undefined, description: 'Answers come from your own server.', tool_name: undefined, files: [] });
    }
    return attached;
}
