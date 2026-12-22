import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    ensureRetellDraft,
    ensureAgentWebhookConfig,
    setRetellAgentKnowledgeBase,
    REQUIRED_WEBHOOK_EVENTS,
    type RetellAgent,
} from './retell';

/**
 * A small fake of Retell's versioning: the latest version of an agent and its
 * LLM is either a draft or published, and a published version is read-only
 * (update-agent / update-retell-llm answer 422, as Retell does).
 */
function fakeRetell(start: { version: number; published: boolean; events?: string[] }) {
    const state = {
        version: start.version,
        published: start.published,
        events: start.events ?? ['call_started', 'call_ended', 'call_analyzed', 'transcript_updated'],
        kbs: [] as string[],
        calls: [] as string[],
    };
    const agent = () => ({
        agent_id: 'agent_1', version: state.version, is_published: state.published,
        webhook_events: [...state.events], response_engine: { type: 'retell-llm', llm_id: 'llm_1' },
    });
    const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const readOnly = () => json({ status: 'error', message: 'Cannot find requested asset under given api key' }, 422);

    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
        const path = new URL(url).pathname;
        const method = init.method ?? 'GET';
        state.calls.push(`${method} ${path}`);
        const body = init.body ? JSON.parse(String(init.body)) : {};
        if (path.startsWith('/get-agent/')) return json(agent());
        if (path.startsWith('/get-retell-llm/')) return json({ llm_id: 'llm_1', version: state.version, knowledge_base_ids: [...state.kbs] });
        if (path.startsWith('/create-agent-version/')) {
            if (body.base_version !== state.version) return json({ status: 'error' }, 400);
            state.version += 1;
            state.published = false;
            return json(agent(), 201);
        }
        if (path.startsWith('/update-agent/')) {
            if (state.published) return readOnly();
            if (body.webhook_events) state.events = body.webhook_events;
            return json(agent());
        }
        if (path.startsWith('/update-retell-llm/')) {
            if (state.published) return readOnly();
            if (body.knowledge_base_ids) state.kbs = body.knowledge_base_ids;
            return json({ llm_id: 'llm_1' });
        }
        if (path.startsWith('/publish-agent-version/')) {
            if (body.version !== state.version) return json({ status: 'error' }, 400);
            state.published = true;
            return new Response('', { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return json({ status: 'error', message: `unexpected ${method} ${path}` }, 404);
    }));
    return state;
}

afterEach(() => vi.unstubAllGlobals());

describe('editing Retell agents whose latest version is published', () => {
    it('starts a draft from the published version', async () => {
        const state = fakeRetell({ version: 3, published: true });
        const draft = await ensureRetellDraft('k', 'agent_1');
        expect(draft.version).toBe(4);
        expect(draft.is_published).toBe(false);
        expect(state.calls).toContain('POST /create-agent-version/agent_1');
    });

    it('keeps an existing draft and creates none', async () => {
        const state = fakeRetell({ version: 5, published: false });
        const draft = await ensureRetellDraft('k', 'agent_1');
        expect(draft.version).toBe(5);
        expect(state.calls.some(c => c.includes('create-agent-version'))).toBe(false);
    });

    it('sync adds missing webhook events to a published agent without a 422, then publishes', async () => {
        const state = fakeRetell({ version: 0, published: true });
        const agent = (await (await fetch('https://api.retellai.com/get-agent/agent_1')).json()) as RetellAgent;
        await expect(ensureAgentWebhookConfig('k', agent)).resolves.toBe(true);
        expect(state.events).toEqual(expect.arrayContaining([...REQUIRED_WEBHOOK_EVENTS]));
        expect(state.version).toBe(1);
        expect(state.published).toBe(true);
    });

    it('sync leaves an unpublished draft unpublished', async () => {
        const state = fakeRetell({ version: 2, published: false });
        const agent = (await (await fetch('https://api.retellai.com/get-agent/agent_1')).json()) as RetellAgent;
        await ensureAgentWebhookConfig('k', agent);
        expect(state.calls.some(c => c.includes('create-agent-version'))).toBe(false);
        expect(state.published).toBe(false);
    });

    it('attaches a knowledge base to a published agent', async () => {
        const state = fakeRetell({ version: 1, published: true });
        await expect(setRetellAgentKnowledgeBase('k', 'agent_1', 'kb_1', true)).resolves.toBe(true);
        expect(state.kbs).toEqual(['kb_1']);
        expect(state.published).toBe(true);
        expect(state.version).toBe(2);
    });
});
