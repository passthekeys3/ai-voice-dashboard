import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENT = '11111111-1111-4111-8111-111111111111';
let agentRow: Record<string, unknown>;
const updates: Record<string, unknown>[] = [];

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: () => {
            const c: Record<string, unknown> = {};
            c.select = () => c; c.eq = () => c;
            c.single = async () => ({ data: agentRow, error: null });
            c.update = (v: Record<string, unknown>) => { updates.push(v); return { eq: () => ({ eq: async () => ({ error: null }) }) }; };
            return c;
        },
    }),
}));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ agency: { id: 'ag' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/providers/resolve-keys', () => ({ resolveProviderApiKeys: async () => ({}), getProviderKey: () => 'key_test' }));
const backendFor = vi.hoisted(() => vi.fn(async () => ({}) as unknown));
vi.mock('@/lib/booking/server', () => ({ bookingBackendFor: backendFor }));
const retell = vi.hoisted(() => ({ setRetellBookingTools: vi.fn(async () => true) }));
vi.mock('@/lib/providers/retell', async (orig) => ({ ...(await orig<typeof import('@/lib/providers/retell')>()), ...retell }));

import { PUT } from './route';

function put(body: unknown) {
    return PUT(new NextRequest(`http://localhost/api/agents/${AGENT}/live-booking`, { method: 'PUT', body: JSON.stringify(body) }), { params: Promise.resolve({ id: AGENT }) });
}

beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com';
    updates.length = 0;
    retell.setRetellBookingTools.mockClear();
    backendFor.mockResolvedValue({});
    agentRow = { id: AGENT, name: 'Front Desk', agency_id: 'ag', client_id: null, provider: 'retell', external_id: 'agent_ext', config: { voice_id: 'v' } };
});

const body = { enabled: true, calendar: 'google', calendar_id: 'primary', timezone: 'America/New_York' };

describe('PUT /api/agents/[id]/live-booking', () => {
    it('adds the tools to the Retell agent and saves settings without returning the secret', async () => {
        const res = await put(body);
        expect(res.status).toBe(200);
        const [, extId, tools] = retell.setRetellBookingTools.mock.calls[0] as unknown as [string, string, Array<{ url: string }>];
        expect(extId).toBe('agent_ext');
        expect(tools[0].url).toMatch(new RegExp(`^https://app\\.example\\.com/api/webhooks/booking/${AGENT}\\?key=[0-9a-f]{48}$`));
        const saved = (updates[0].config as { live_booking: { secret: string }; voice_id: string });
        expect(saved.voice_id).toBe('v');
        expect(saved.live_booking.secret).toMatch(/^[0-9a-f]{48}$/);
        expect(JSON.stringify(await res.json())).not.toContain(saved.live_booking.secret);
    });

    it('refuses when the calendar is not connected, changing nothing', async () => {
        backendFor.mockResolvedValue(null);
        const res = await put(body);
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('Connect Google Calendar in Integrations first');
        expect(retell.setRetellBookingTools).not.toHaveBeenCalled();
        expect(updates).toHaveLength(0);
    });

    it('removes the tools when turned off', async () => {
        await put({ ...body, enabled: false });
        expect((retell.setRetellBookingTools.mock.calls[0] as unknown[])[2]).toEqual([]);
    });

    it('only supports Retell and Vapi', async () => {
        agentRow.provider = 'bland';
        expect((await put(body)).status).toBe(400);
    });
});
