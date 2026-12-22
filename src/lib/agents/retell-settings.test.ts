import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '@/lib/mcp/fake-supabase';
import { readProviderSettings, updateProviderSettings } from './provider-settings';

vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));

let agent: Record<string, unknown>;
let answers: Record<string, () => Response>;
let sent: { path: string; body: Record<string, unknown> }[];

const tables = () => ({
    agencies: [{ id: 'agency-1', plan_type: 'self_service', retell_api_key: 'key' }],
    agents: [{ id: 'agent-1', agency_id: 'agency-1', client_id: null, provider: 'retell', external_id: 'agent_x', config: {} }],
});
const read = () => readProviderSettings(fakeSupabase(tables()) as never, 'agency-1', { external_id: 'agent_x', provider: 'retell', config: {} } as never);

beforeEach(() => {
    sent = [];
    agent = { agent_id: 'agent_x', agent_name: 'Desk', voice_id: '11labs-Lily', language: 'en-US', version: 3, is_published: false, response_engine: { type: 'retell-llm', llm_id: 'llm_1' } };
    answers = {
        '/get-retell-llm/llm_1': () => Response.json({ llm_id: 'llm_1', model: 'gpt-5.4', general_prompt: 'Real prompt', begin_message: 'Hi' }),
        '/get-conversation-flow/flow_1?version=7': () => Response.json({ global_prompt: 'Be kind', model_config: { type: 'cascading', primary: { model: 'claude-5.5-haiku' } } }),
        '/list-voices': () => Response.json([{ voice_id: '11labs-Lily', provider: 'elevenlabs' }]),
    };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const path = url.pathname + url.search;
        if (init?.method && init.method !== 'GET') sent.push({ path: url.pathname, body: init.body ? JSON.parse(String(init.body)) : {} });
        if (url.pathname.startsWith('/get-agent/')) return Response.json(agent);
        return answers[path]?.() ?? Response.json({});
    }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('reading a Retell agent', () => {
    it('gives a conversation flow its own model and prompt, not our defaults', async () => {
        agent.response_engine = { type: 'conversation-flow', conversation_flow_id: 'flow_1', version: 7 };
        expect(await read()).toMatchObject({ engine: 'conversation-flow', llm_id: '', llm_model: 'claude-5.5-haiku', prompt: 'Be kind' });
    });

    it('leaves what Retell has not set empty, and uses Retell\'s own response speed', async () => {
        expect(await read()).toMatchObject({ engine: 'retell-llm', llm_model: 'gpt-5.4', prompt: 'Real prompt', voice_model: '', responsiveness: 1 });
        agent.responsiveness = 0;
        expect((await read()).responsiveness).toBe(0);
    });

    it('fails when the prompt cannot be read, so an empty one is never saved over it', async () => {
        answers['/get-retell-llm/llm_1'] = () => Response.json({ error: 'no' }, { status: 404 });
        await expect(read()).rejects.toThrow('Failed to fetch from provider');
    });
});

describe('saving a Retell agent', () => {
    it('leaves a flow\'s prompt and model alone', async () => {
        agent.response_engine = { type: 'conversation-flow', conversation_flow_id: 'flow_1', version: 7 };
        // What the editor sends for a flow: no prompt, no model, and no language when it has several
        await updateProviderSettings(fakeSupabase(tables()) as never, 'agency-1', 'agent-1', { agent_name: 'New name', voice_id: '11labs-Lily', voice_model: null, responsiveness: 1 });
        const update = sent.find((s) => s.path.startsWith('/update-agent/'))!;
        expect(update.body).toMatchObject({ agent_name: 'New name', voice_model: null, responsiveness: 1 });
        expect(update.body).not.toHaveProperty('language');
        expect(sent.some((s) => /llm|flow/.test(s.path))).toBe(false);
    });
});
