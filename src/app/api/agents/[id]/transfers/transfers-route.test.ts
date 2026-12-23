import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const AGENT = '11111111-1111-4111-8111-111111111111';
let agentRow: Record<string, unknown> | null;
let ownNumbers: { phone_number: string }[];
let admin: boolean;
const filters: unknown[][] = [];
const updates: Record<string, unknown>[] = [];

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: () => {
            const c: Record<string, unknown> = {};
            c.select = () => c;
            c.eq = (...args: unknown[]) => { filters.push(args); return c; };
            c.in = () => c;
            c.limit = async () => ({ data: ownNumbers, error: null });
            c.single = async () => ({ data: agentRow, error: null });
            c.update = (v: Record<string, unknown>) => { updates.push(v); return { eq: () => ({ eq: async () => ({ error: null }) }) }; };
            return c;
        },
    }),
}));
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => ({ agency: { id: 'ag' } }), isAgencyAdmin: () => admin }));
vi.mock('@/lib/providers/resolve-keys', () => ({ resolveProviderApiKeys: async () => ({}), getProviderKey: () => 'key_test' }));
const tools = vi.hoisted(() => ({ replaceRetellTools: vi.fn(), replaceVapiTools: vi.fn() }));
vi.mock('@/lib/providers/retell', () => ({ replaceRetellTools: tools.replaceRetellTools }));
vi.mock('@/lib/providers/vapi', () => ({ replaceVapiTools: tools.replaceVapiTools }));

import { PUT } from './route';

const desk = { label: 'Service desk', number: '+14155550142', when: 'A repair question.' };
async function put(transfers: unknown) {
    const res = await PUT(new NextRequest(`http://localhost/api/agents/${AGENT}/transfers`, { method: 'PUT', body: JSON.stringify({ transfers }) }), { params: Promise.resolve({ id: AGENT }) });
    return { status: res.status, body: await res.json() };
}

beforeEach(() => {
    filters.length = 0;
    updates.length = 0;
    ownNumbers = [];
    admin = true;
    tools.replaceRetellTools.mockReset().mockResolvedValue(true);
    tools.replaceVapiTools.mockReset().mockResolvedValue(undefined);
    agentRow = { id: AGENT, client_id: null, provider: 'retell', external_id: 'ext', config: { voice_id: 'v' } };
});

describe('PUT /api/agents/[id]/transfers', () => {
    it('adds the tool to the agent, then saves next to its other settings', async () => {
        expect(await put([desk])).toEqual({ status: 200, body: { data: { transfers: [desk] } } });
        expect(tools.replaceRetellTools.mock.calls[0].slice(0, 2)).toEqual(['key_test', 'ext']);
        expect(tools.replaceRetellTools.mock.calls[0][2]).toHaveLength(1);
        expect(updates[0].config).toEqual({ voice_id: 'v', transfers: [desk] });
        expect(filters).toContainEqual(['agency_id', 'ag']);
    });

    it('updates Vapi agents, and removes the tool for an empty list', async () => {
        agentRow!.provider = 'vapi';
        expect((await put([])).status).toBe(200);
        expect(tools.replaceVapiTools.mock.calls[0][2]).toEqual([]);
        expect(tools.replaceRetellTools).not.toHaveBeenCalled();
    });

    it('refuses a number this agent answers itself', async () => {
        ownNumbers = [{ phone_number: desk.number }];
        expect((await put([desk])).status).toBe(400);
        expect(tools.replaceRetellTools).not.toHaveBeenCalled();
    });

    it('saves nothing when the provider did not take it', async () => {
        tools.replaceRetellTools.mockRejectedValue(new Error('down'));
        expect((await put([desk])).status).toBe(502);
        tools.replaceRetellTools.mockResolvedValue(false); // conversation flow
        expect((await put([desk])).status).toBe(400);
        expect(updates).toHaveLength(0);
    });

    it('is for agency admins, their own agents, and providers that support it', async () => {
        agentRow!.provider = 'elevenlabs';
        expect((await put([desk])).status).toBe(400);
        agentRow = null;
        expect((await put([desk])).status).toBe(404);
        admin = false;
        expect((await put([desk])).status).toBe(403);
    });
});
