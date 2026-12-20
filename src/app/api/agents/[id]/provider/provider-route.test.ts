import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const retell = vi.hoisted(() => ({
    getRetellAgent: vi.fn(),
    updateRetellAgent: vi.fn(),
    getRetellLLM: vi.fn(),
    updateRetellLLM: vi.fn(),
    publishRetellAgent: vi.fn(),
}));

vi.mock('@/lib/providers/retell', async (orig) => ({
    ...(await orig<typeof import('@/lib/providers/retell')>()),
    ...retell,
}));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: vi.fn(async () => ({ agency: { id: 'agency-1' }, profile: { role: 'agency_admin' }, client: null })),
    isAgencyAdmin: vi.fn(() => true),
}));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: vi.fn(async () => ({})),
    getProviderKey: vi.fn(() => 'key_test'),
}));

const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const agentRow = { id: AGENT_ID, agency_id: 'agency-1', client_id: null, provider: 'retell', external_id: 'agent_ext', config: {} };

function chain(result: unknown) {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'update']) c[m] = vi.fn(() => c);
    c.single = vi.fn(async () => ({ data: result, error: null }));
    c.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
    return c;
}
vi.mock('@/lib/supabase/server', () => ({
    createClient: vi.fn(async () => ({ from: vi.fn(() => chain(agentRow)) })),
}));

import { PATCH } from './route';

function patch(body: unknown) {
    return PATCH(new NextRequest(`http://localhost/api/agents/${AGENT_ID}/provider`, { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: AGENT_ID }) });
}

beforeEach(() => {
    for (const f of Object.values(retell)) f.mockReset();
    retell.getRetellAgent.mockResolvedValue({ agent_id: 'agent_ext', response_engine: { type: 'retell-llm', llm_id: 'llm_1' } });
    retell.getRetellLLM.mockResolvedValue({ llm_id: 'llm_1', model: 'gpt-6-luna' });
});

describe('PATCH /api/agents/[id]/provider (Retell)', () => {
    it('publishes once after a prompt change so live calls use it', async () => {
        const res = await patch({ prompt: 'New prompt' });
        expect(res.status).toBe(200);
        expect(retell.updateRetellLLM).toHaveBeenCalledWith('key_test', 'llm_1', { general_prompt: 'New prompt' });
        expect(retell.publishRetellAgent).toHaveBeenCalledTimes(1);
        expect(retell.publishRetellAgent).toHaveBeenCalledWith('key_test', 'agent_ext');
    });

    it('does not publish when nothing changed on Retell', async () => {
        const res = await patch({});
        expect(res.status).toBe(200);
        expect(retell.publishRetellAgent).not.toHaveBeenCalled();
    });

    it('still saves when publishing fails', async () => {
        retell.publishRetellAgent.mockRejectedValue(new Error('publish failed'));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = await patch({ voice_id: '11labs-Adrian' });
        expect(res.status).toBe(200);
        expect(retell.updateRetellAgent).toHaveBeenCalled();
    });
});
