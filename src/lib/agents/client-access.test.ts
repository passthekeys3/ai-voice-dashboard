import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
    user: null as unknown,
    agent: null as Record<string, unknown> | null,
    inserted: [] as { client: string; table: string; row: Record<string, unknown> }[],
    tables: [] as string[],
}));
const settings = vi.hoisted(() => ({ readProviderSettings: vi.fn(), updateProviderSettings: vi.fn() }));
const vapiKb = vi.hoisted(() => ({
    getVapiKnowledgeBase: vi.fn(), updateVapiKnowledgeBase: vi.fn(), deleteVapiKnowledgeBase: vi.fn(),
    setVapiAssistantKnowledgeBase: vi.fn(), deleteVapiFile: vi.fn(),
}));
const blandKb = vi.hoisted(() => ({ deleteBlandKnowledgeBase: vi.fn() }));
const createVapiAssistant = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth', () => ({
    getCurrentUser: vi.fn(async () => state.user),
    isAgencyAdmin: (u: { profile: { role: string } }) => ['agency_admin', 'agency_member'].includes(u.profile.role),
}));
vi.mock('@/lib/agents/provider-settings', () => settings);
vi.mock('@/lib/providers/vapi-kb', () => ({ VAPI_KB_PENDING: 'pending', isVapiNotFound: () => false, ...vapiKb }));
vi.mock('@/lib/providers/bland-kb', () => blandKb);
vi.mock('@/lib/providers/vapi', () => ({ createVapiAssistant }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: vi.fn(async () => ({})),
    resolveKeysForNewAgent: vi.fn(async () => ({ vapi_api_key: 'key', source: { vapi: 'agency' } })),
    autoSelectProvider: () => ({ provider: 'vapi', apiKey: 'key' }),
    getProviderKey: () => 'key',
    noKeyMessage: () => 'No key',
}));

function db(client: string) {
    return {
        name: client,
        from(table: string) {
            state.tables.push(table);
            const chain: Record<string, unknown> = {};
            let row: unknown = table === 'agents' ? state.agent : { id: 'found' };
            for (const m of ['select', 'eq', 'is', 'update']) chain[m] = () => chain;
            chain.insert = (r: Record<string, unknown>) => {
                state.inserted.push({ client, table, row: r });
                row = { id: 'new-agent', ...r };
                return chain;
            };
            chain.single = async () => ({ data: row, error: null });
            chain.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(done);
            return chain;
        },
    };
}
vi.mock('@/lib/supabase/server', () => ({
    createClient: vi.fn(async () => db('session')),
    createServiceClient: vi.fn(() => db('service')),
}));

import { GET as readSettings, PATCH as saveSettings } from '@/app/api/agents/[id]/provider/route';
import { PATCH as saveAgent, DELETE as deleteAgent } from '@/app/api/agents/[id]/route';
import { POST as createAgent } from '@/app/api/agents/create/route';
import { POST as createKb, DELETE as deleteKb } from '@/app/api/agents/[id]/knowledge-base/route';
import { POST as addSource } from '@/app/api/agents/[id]/knowledge-base/sources/route';
import { DELETE as removeSource } from '@/app/api/agents/[id]/knowledge-base/sources/[sourceId]/route';

const ID = '11111111-1111-4111-8111-111111111111';
const all = { can_edit_agents: true, can_create_agents: true };
const signIn = (role: string, permissions: Record<string, boolean> = all) => {
    const client = role.startsWith('client') ? { id: 'mine', permissions } : undefined;
    state.user = {
        id: 'u', profile: { role, client_id: client?.id ?? null }, client,
        agency: { id: 'agency-1', plan_type: 'self_service', subscription_status: 'active', subscription_price_id: 'price' },
    };
};
const req = (method: string, body?: unknown) =>
    new NextRequest(`http://localhost/api/agents/${ID}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
const ctx = { params: Promise.resolve({ id: ID }) };
const source = (sourceId: string) => ({ params: Promise.resolve({ id: ID, sourceId }) });

beforeEach(() => {
    vi.clearAllMocks();
    state.agent = { id: ID, name: 'Riley', client_id: 'mine', provider: 'vapi', external_id: 'ext', config: { knowledge_base_id: 'kb' } };
    state.inserted = [];
    state.tables = [];
    settings.readProviderSettings.mockResolvedValue({ prompt: 'Hi' });
    vapiKb.getVapiKnowledgeBase.mockResolvedValue({ fileIds: ['file-1', 'file-2'] });
    createVapiAssistant.mockResolvedValue({ id: 'ext-new' });
    signIn('client_admin');
});

describe('changing an agent as a client login', () => {
    it('reads and saves their own agent with the service client', async () => {
        expect((await readSettings(req('GET'), ctx)).status).toBe(200);
        expect((await saveSettings(req('PATCH', { prompt: 'New', voice_id: 'Elliot' }), ctx)).status).toBe(200);
        expect(settings.updateProviderSettings).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'service' }), 'agency-1', ID, { prompt: 'New', voice_id: 'Elliot' });
    });

    it('drops the fields that belong to the agency', async () => {
        await saveSettings(req('PATCH', {
            prompt: 'New', _original_client_id: 'other', llm_model: 'big', model: 'big', model_provider: 'x', voice_model: 'x',
            transcriber: { provider: 'x' }, enable_safety_guardrails: false, safety_guardrails_categories: [], client_id: 'other',
        }), ctx);
        expect(settings.updateProviderSettings.mock.calls[0][3]).toEqual({ prompt: 'New' });
    });

    it.each([{ prompt: 'x'.repeat(50_001) }, { prompt: { a: 1 } }, { agent_name: '  ' }, { voice_id: '../x' }])('rejects bad values', async (body) => {
        expect((await saveSettings(req('PATCH', body), ctx)).status).toBe(400);
        expect(settings.updateProviderSettings).not.toHaveBeenCalled();
    });

    it.each([
        ['another client’s agent', () => { state.agent!.client_id = 'other'; }],
        ['an agent without a client', () => { state.agent!.client_id = null; }],
        ['the permission turned off', () => signIn('client_admin', { can_edit_agents: false, can_create_agents: true })],
        ['a view-only member', () => signIn('client_member')],
        ['a login whose client is gone', () => { signIn('client_admin'); (state.user as { client?: unknown }).client = undefined; state.agent!.client_id = null; }],
    ])('refuses everything for %s', async (_name, arrange) => {
        arrange();
        const results = await Promise.all([
            readSettings(req('GET'), ctx), saveSettings(req('PATCH', { prompt: 'x' }), ctx),
            createKb(req('POST'), ctx), deleteKb(req('DELETE'), ctx),
            addSource(req('POST', { type: 'text', content: 'x' }), ctx), removeSource(req('DELETE'), source('file-1')),
        ]);
        expect(results.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403]);
        expect(settings.updateProviderSettings).not.toHaveBeenCalled();
        expect(vapiKb.deleteVapiFile).not.toHaveBeenCalled();
    });

    it('still can’t reassign, switch off or delete an agent', async () => {
        expect((await saveAgent(req('PATCH', { client_id: null, is_active: false }), ctx)).status).toBe(403);
        expect((await deleteAgent(req('DELETE'), ctx)).status).toBe(403);
    });
});

describe('removing a knowledge source', () => {
    it('removes one of this agent’s files', async () => {
        expect((await removeSource(req('DELETE'), source('file-1'))).status).toBe(200);
        expect(vapiKb.updateVapiKnowledgeBase).toHaveBeenCalledWith('key', 'kb', { fileIds: ['file-2'] });
        expect(vapiKb.deleteVapiFile).toHaveBeenCalledWith('key', 'file-1');
    });

    it.each(['client_admin', 'agency_admin'])('never deletes another agent’s file (%s)', async (role) => {
        signIn(role);
        expect((await removeSource(req('DELETE'), source('someone-elses'))).status).toBe(404);
        state.agent = { ...state.agent, provider: 'bland', config: { knowledge_base_id: 'on', bland_kb_ids: ['kb_1'] } };
        expect((await removeSource(req('DELETE'), source('kb_other'))).status).toBe(404);
        expect(vapiKb.deleteVapiFile).not.toHaveBeenCalled();
        expect(blandKb.deleteBlandKnowledgeBase).not.toHaveBeenCalled();
    });
});

describe('creating an agent', () => {
    const body = { name: 'New', provider: 'vapi', client_id: 'other', phone_number_id: 'pn-1', llm_model: 'big-model' };

    it('puts a client’s agent under their own account, on the default model, without a number', async () => {
        expect((await createAgent(req('POST', body))).status).toBe(201);
        expect(state.inserted).toEqual([{ client: 'service', table: 'agents', row: expect.objectContaining({ agency_id: 'agency-1', client_id: 'mine' }) }]);
        expect(state.tables).not.toContain('phone_numbers');
        expect(createVapiAssistant.mock.calls[0][1].model.model).not.toBe('big-model');
    });

    it.each([['client_admin', { can_create_agents: false }], ['client_member', all]])('refuses %s without the right to', async (role, permissions) => {
        signIn(role, permissions);
        expect((await createAgent(req('POST', body))).status).toBe(403);
        expect(createVapiAssistant).not.toHaveBeenCalled();
    });

    it('leaves staff as they were', async () => {
        signIn('agency_admin');
        expect((await createAgent(req('POST', body))).status).toBe(201);
        expect(state.inserted[0]).toMatchObject({ client: 'session', row: { client_id: 'other' } });
        expect(createVapiAssistant.mock.calls[0][1].model.model).toBe('big-model');
        await saveSettings(req('PATCH', { prompt: 'x', model: 'big', _original_client_id: null }), ctx);
        expect(settings.updateProviderSettings.mock.calls[0][3]).toEqual({ prompt: 'x', model: 'big', _original_client_id: null });
    });
});
