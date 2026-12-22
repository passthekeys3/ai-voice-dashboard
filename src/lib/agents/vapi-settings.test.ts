import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';
import { VAPI_VOICE_OPTIONS, vapiVoice } from '@/lib/constants/vapi-voices';
import { listVoices } from '@/lib/providers/voices';
import { vapiErrorMessage } from '@/lib/providers/vapi-error';
import { updateProviderSettings } from './provider-settings';

vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));

const bookingTool = { type: 'function', function: { name: 'book_appointment' }, server: { url: 'https://app.test/book' } };
const assistant = {
    id: 'assistant-1',
    name: 'Riley',
    voice: { provider: 'vapi', voiceId: 'Elliot', version: 2, language: 'auto', speed: 1.1 },
    model: {
        provider: 'openai', model: 'gpt-4.1', temperature: 0.3, maxTokens: 250, toolIds: ['tool-1'], tools: [bookingTool],
        knowledgeBase: { provider: 'custom' }, reasoningEffort: 'low', messages: [{ role: 'system', content: 'Old prompt' }],
    },
    transcriber: { provider: 'deepgram', model: 'nova-3', language: 'en', keyterm: ['Riley'] },
};
/** What the agent editor sends when only the prompt was changed */
const unchanged = { agent_name: 'Riley', voice_id: 'Elliot', voice_provider: 'vapi', language: 'en', first_message: 'Hi', model: 'gpt-4.1', model_provider: 'openai' };

let current: Record<string, unknown>;
let sent: Record<string, Record<string, unknown>>;

async function save(body: Record<string, unknown>) {
    const tables: Tables = {
        agencies: [{ id: 'agency-1', plan_type: 'self_service', vapi_api_key: 'private' }],
        agents: [{ id: 'agent-1', agency_id: 'agency-1', client_id: null, provider: 'vapi', external_id: 'assistant-1', config: {} }],
    };
    await updateProviderSettings(fakeSupabase(tables) as never, 'agency-1', 'agent-1', body);
    return tables.agents[0].config as Record<string, unknown>;
}

beforeEach(() => {
    current = structuredClone(assistant);
    sent = {};
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') sent = JSON.parse(String(init.body));
        return Response.json(current);
    }));
});

describe('saving a Vapi agent', () => {
    it('changes the prompt and keeps the tools, knowledge base and other settings', async () => {
        await save({ ...unchanged, prompt: 'New prompt' });
        expect(sent.model).toEqual({ ...assistant.model, messages: [{ role: 'system', content: 'New prompt' }] });
        // Vapi replaces these objects whole, so leave them out when nothing in them changed
        expect(sent.voice).toBeUndefined();
        expect(sent.transcriber).toBeUndefined();
    });

    it('keeps shared settings when the model moves to another company, and drops the rest', async () => {
        await save({ ...unchanged, model: 'claude-haiku-5-5' });
        expect(sent.model).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-5-5', toolIds: ['tool-1'], tools: [bookingTool], temperature: 0.3 });
        expect(sent.model).not.toHaveProperty('reasoningEffort');
    });

    it('leaves a model we do not offer on its own provider', async () => {
        current = { ...assistant, model: { ...assistant.model, provider: 'groq', model: 'llama-4' } };
        await save({ ...unchanged, model: 'llama-4', prompt: 'New prompt' });
        expect(sent.model).toMatchObject({ provider: 'groq', model: 'llama-4' });
    });

    it('sends a new Vapi voice in the newer version', async () => {
        const config = await save({ ...unchanged, voice_id: 'Savannah' });
        expect(sent.voice).toEqual({ provider: 'vapi', voiceId: 'Savannah', version: 2, speed: 1.1 });
        expect(config.voice_id).toBe('Savannah');
    });

    it('does not carry speed over to another voice provider', async () => {
        await save({ ...unchanged, voice_provider: '11labs', voice_id: 'custom-voice-id' });
        expect(sent.voice).toEqual({ provider: '11labs', voiceId: 'custom-voice-id' });
    });

    it('keeps the old voice when a provider is picked without a voice', async () => {
        const config = await save({ ...unchanged, voice_provider: '11labs', voice_id: '' });
        expect(sent.voice).toBeUndefined();
        expect(config).toMatchObject({ voice_provider: 'vapi', voice_id: 'Elliot' });
    });

    it('keeps the other speech settings when the language changes', async () => {
        await save({ ...unchanged, language: 'es' });
        expect(sent.transcriber).toEqual({ ...assistant.transcriber, language: 'es' });
    });
});

describe('Vapi voices', () => {
    it('lists Vapi\'s active voices, without the retired ones', async () => {
        const keys = { vapi_api_key: 'private', retell_api_key: null, bland_api_key: null, elevenlabs_api_key: null } as never;
        const names = (await listVoices(keys, 'vapi')).map((v) => v.name);
        expect(names).toHaveLength(22);
        expect(names).toEqual(expect.arrayContaining(['Elliot', 'Clara', 'Savannah']));
        for (const retired of ['Spencer', 'Neha', 'Harry', 'Cole', 'Paige', 'Hana', 'Lily', 'Kylie']) expect(names).not.toContain(retired);
    });

    it('sends each voice to the right provider', () => {
        for (const voice of VAPI_VOICE_OPTIONS) expect(vapiVoice(voice.id)).toMatchObject({ provider: 'vapi', voiceId: voice.id });
        expect(vapiVoice('Zoe')).not.toHaveProperty('version');
        expect(vapiVoice('OZ0L6eISlOejga3XjDFt')).toEqual({ provider: '11labs', voiceId: 'OZ0L6eISlOejga3XjDFt' });
    });
});

describe('Vapi call errors', () => {
    it.each([
        [{ type: 'daily-call-join-error', error: { message: 'Failed to load call object bundle' } }, 'Failed to load call object bundle'],
        [{ type: 'daily-error', error: { error: { errorMsg: 'Meeting has ended' } } }, 'Meeting has ended'],
        [{ type: 'start-method-error', error: { error: { message: ['Invalid Key', 'Check it'], statusCode: 401 } } }, 'Invalid Key. Check it'],
        [new Error('Plain'), 'Plain'],
        [{}, 'The call failed to start. Please try again.'],
        [undefined, 'The call failed to start. Please try again.'],
    ])('reads %j', (error, text) => expect(vapiErrorMessage(error)).toBe(text));
});
