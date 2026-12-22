import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as vapiKb from './vapi-kb';
import { setRetellAgentKnowledgeBase } from './retell';
import { blandKnowledgeBaseTools } from './bland-kb';
import { initiateCall } from '@/lib/calls/initiate';

type Call = { method: string; url: string; body?: Record<string, unknown> };
let calls: Call[];
let respond: (c: Call) => unknown;

beforeEach(() => {
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const c: Call = {
            method: init.method ?? 'GET',
            url: String(input),
            body: typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined,
        };
        calls.push(c);
        return new Response(JSON.stringify(respond(c) ?? {}), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Knowledge set up in Vapi', () => {
    const query = (id: string, name: string, fileIds: string[]) => ({ id, type: 'query', function: { name: `${name}-search` }, knowledgeBases: [{ provider: 'google', name, model: 'gemini-3.5-flash', description: 'About us', fileIds }] });

    it('is read from every kind of attached tool, without the one this app manages', async () => {
        respond = ({ url }) => {
            const path = new URL(url).pathname;
            if (path === '/assistant/asst_1') return { model: {
                toolIds: ['ours', 'prices', 'transfer', 'gone'], toolRefs: [{ toolId: 'menu', version: 'v3' }], tools: [query('x', 'inline', ['f3'])],
            } };
            if (path === '/file') return [{ id: 'f1', name: 'a1b2', originalName: 'Prices.pdf', status: 'done' }, { id: 'f3', name: 'faq.txt', status: 'processing' }];
            if (path === '/tool/prices') return query('prices', 'prices', ['f1', 'deleted-file']);
            if (path === '/tool/menu') return query('menu', 'menu', []);
            if (path === '/tool/transfer') return { id: 'transfer', type: 'transferCall' };
            throw new Error(`Vapi KB API error: 404 ${path}`);
        };
        const found = await vapiKb.listAttachedVapiKnowledge('k', 'asst_1', 'ours');
        expect(found.map((kb) => kb.name)).toEqual(['prices', 'menu', 'inline']);
        expect(found[0]).toEqual({
            name: 'prices', model: 'gemini-3.5-flash', description: 'About us', tool_name: 'prices-search',
            files: [{ name: 'Prices.pdf', status: 'done' }, { name: 'File no longer in Vapi', status: 'missing' }],
        });
        expect(found[2].files).toEqual([{ name: 'faq.txt', status: 'processing' }]);
        expect(calls.every((c) => c.method === 'GET')).toBe(true);
        expect(calls.some((c) => c.url.endsWith('/tool/ours'))).toBe(false);
    }, 15_000);

    it('includes a custom knowledge server, and is empty for an agent without any', async () => {
        respond = () => ({ model: { knowledgeBase: { provider: 'custom-knowledge-base', server: { url: 'https://kb.test' } } } });
        expect((await vapiKb.listAttachedVapiKnowledge('k', 'asst_1')).map((kb) => kb.name)).toEqual(['Custom knowledge server']);
        respond = () => ({});
        expect(await vapiKb.listAttachedVapiKnowledge('k', 'asst_1')).toEqual([]);
    });
});

describe('Vapi knowledge base as a query tool', () => {
    it('creates a query tool with the files instead of the removed /knowledge-base', async () => {
        respond = () => ({ id: 'tool_1', type: 'query', knowledgeBases: [{ provider: 'google', name: 'front-desk-kb', fileIds: ['f1'] }] });
        const kb = await vapiKb.createVapiKnowledgeBase('k', { name: 'Front Desk KB', fileIds: ['f1'] });
        expect(calls[0].method).toBe('POST');
        expect(new URL(calls[0].url).pathname).toBe('/tool');
        expect(calls[0].body).toMatchObject({ type: 'query', knowledgeBases: [{ provider: 'google', name: 'front-desk-kb', fileIds: ['f1'] }] });
        expect(kb).toMatchObject({ id: 'tool_1', fileIds: ['f1'] });
        expect(calls.some(c => c.url.includes('/knowledge-base'))).toBe(false);
    });

    it('updates the file list on the existing tool', async () => {
        respond = (c) => c.method === 'GET'
            ? { id: 'tool_1', type: 'query', knowledgeBases: [{ provider: 'google', name: 'kb', description: 'd', fileIds: ['f1'] }] }
            : { id: 'tool_1', type: 'query', knowledgeBases: [{ provider: 'google', name: 'kb', fileIds: ['f1', 'f2'] }] };
        await vapiKb.updateVapiKnowledgeBase('k', 'tool_1', { fileIds: ['f1', 'f2'] });
        const patch = calls.find(c => c.method === 'PATCH')!;
        expect(new URL(patch.url).pathname).toBe('/tool/tool_1');
        expect(patch.body).toEqual({ knowledgeBases: [{ provider: 'google', name: 'kb', description: 'd', fileIds: ['f1', 'f2'] }] });
    });

    it('attaches the tool to the assistant, sending the whole model back', async () => {
        respond = (c) => c.method === 'GET' ? { model: { provider: 'openai', model: 'gpt-6-luna', messages: [{ role: 'system', content: 'Hi' }], toolIds: ['other'] } } : {};
        expect(await vapiKb.setVapiAssistantKnowledgeBase('k', 'asst_1', 'tool_1', true)).toBe(true);
        const patch = calls.find(c => c.method === 'PATCH')!;
        expect(patch.body).toEqual({ model: { provider: 'openai', model: 'gpt-6-luna', messages: [{ role: 'system', content: 'Hi' }], toolIds: ['other', 'tool_1'] } });
    });

    it('changes nothing when already attached, and detaches on request', async () => {
        respond = (c) => c.method === 'GET' ? { model: { model: 'gpt-6-luna', toolIds: ['tool_1'] } } : {};
        expect(await vapiKb.setVapiAssistantKnowledgeBase('k', 'asst_1', 'tool_1', true)).toBe(false);
        expect(calls.filter(c => c.method === 'PATCH')).toHaveLength(0);
        expect(await vapiKb.setVapiAssistantKnowledgeBase('k', 'asst_1', 'tool_1', false)).toBe(true);
        expect(calls.find(c => c.method === 'PATCH')!.body).toEqual({ model: { model: 'gpt-6-luna', toolIds: [] } });
    });

    it('makes valid Vapi knowledge base names', () => {
        expect(vapiKb.vapiKbName("Joe's Plumbing — Front Desk KB")).toBe('joe-s-plumbing-front-desk-kb');
        expect(vapiKb.vapiKbName('***')).toBe('knowledge-base');
    });
});

describe('Retell knowledge base on the agent LLM', () => {
    it('adds the KB to the LLM and publishes once', async () => {
        respond = (c) => {
            if (c.url.includes('/get-agent/')) return { agent_id: 'a1', version: 3, is_published: false, response_engine: { type: 'retell-llm', llm_id: 'llm_1' } };
            if (c.url.includes('/get-retell-llm/')) return { llm_id: 'llm_1', knowledge_base_ids: ['kb_old'] };
            return {};
        };
        expect(await setRetellAgentKnowledgeBase('k', 'a1', 'kb_new', true)).toBe(true);
        const upd = calls.find(c => c.url.includes('/update-retell-llm/llm_1'))!;
        expect(upd.body).toEqual({ knowledge_base_ids: ['kb_old', 'kb_new'] });
        expect(calls.filter(c => c.url.includes('/publish-agent-version/a1'))).toHaveLength(1);
    });

    it('does nothing when the KB is already attached', async () => {
        respond = (c) => c.url.includes('/get-agent/')
            ? { agent_id: 'a1', response_engine: { llm_id: 'llm_1' } }
            : { llm_id: 'llm_1', knowledge_base_ids: ['kb_1'] };
        expect(await setRetellAgentKnowledgeBase('k', 'a1', 'kb_1', true)).toBe(false);
        expect(calls.some(c => c.url.includes('update-retell-llm') || c.url.includes('publish-agent'))).toBe(false);
    });

    it('removes the KB on detach', async () => {
        respond = (c) => c.url.includes('/get-agent/')
            ? { agent_id: 'a1', response_engine: { llm_id: 'llm_1' } }
            : { llm_id: 'llm_1', knowledge_base_ids: ['kb_1', 'kb_2'] };
        await setRetellAgentKnowledgeBase('k', 'a1', 'kb_1', false);
        expect(calls.find(c => c.url.includes('update-retell-llm'))!.body).toEqual({ knowledge_base_ids: ['kb_2'] });
    });
});

describe('Bland knowledge bases on calls', () => {
    it('turns stored KB ids into tools entries and ignores junk', () => {
        expect(blandKnowledgeBaseTools({ bland_kb_ids: ['abc-123', 'bad id', 7] })).toEqual(['KB-abc-123']);
        expect(blandKnowledgeBaseTools(null)).toEqual([]);
    });

    it('sends them as tools when placing a Bland call', async () => {
        process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
        respond = () => ({ call_id: 'c1' });
        const res = await initiateCall({
            provider: 'bland', providerApiKey: 'k', externalAgentId: 'pw_1', toNumber: '+15555550100',
            knowledgeBaseTools: ['KB-abc'],
        });
        expect(res.success).toBe(true);
        expect(calls[0].body).toMatchObject({ pathway_id: 'pw_1', tools: ['KB-abc'] });
    });
});
