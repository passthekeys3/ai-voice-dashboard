import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';

let tables: Tables;
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ id: 'u', agency: { id: 'agency-1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => fakeSupabase(tables),
    createServiceClient: () => fakeSupabase(tables),
}));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));
vi.mock('@/lib/retry', () => ({ fetchWithRetry: (url: string, init: RequestInit) => fetch(url, init) }));

import { POST as buy } from './route';
import { POST as sync } from './sync/route';
import { DELETE as release } from './[id]/route';

const ID = '11111111-1111-4111-8111-111111111111';
const AGENT = '22222222-2222-4222-8222-222222222222';
/** What each Retell workspace holds */
let retell: Record<string, string[]>;
let refuse = false;
const requests: { call: string; body?: unknown }[] = [];

const number = (id: string, phone: string) => ({
    id, agency_id: 'agency-1', provider: 'retell', status: 'active', phone_number: phone, external_id: phone,
});
const active = () => tables.phone_numbers.filter((n) => n.status === 'active').map((n) => n.phone_number);
const request = (method: string, body?: unknown) => new NextRequest('http://localhost/api/phone-numbers', {
    method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
});

beforeEach(() => {
    vi.stubEnv('PLATFORM_RETELL_API_KEY', '');
    for (const level of ['error', 'info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    requests.length = 0;
    refuse = false;
    retell = { 'agency-key': ['+15125550001'], 'client-key': ['+15125550003'] };
    tables = {
        agencies: [{ id: 'agency-1', plan_type: 'self_service', retell_api_key: 'agency-key' }],
        clients: [{ id: 'c', agency_id: 'agency-1', retell_api_key: 'client-key' }],
        agents: [{ id: AGENT, agency_id: 'agency-1', external_id: 'agent_ext' }],
        phone_numbers: [number(ID, '+15125550001'), number('gone', '+15125550002')],
    };
    // Behaves like Retell's documented API; anything else is a 404, as it is there
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url);
        const method = init.method ?? 'GET';
        const own = retell[(new Headers(init.headers).get('Authorization') ?? '').replace('Bearer ', '')];
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        requests.push({ call: `${method} ${pathname}`, body });
        if (!own) return Response.json({}, { status: 401 });
        if (refuse) return Response.json({}, { status: 500 });
        if (`${method} ${pathname}` === 'GET /v2/list-phone-numbers') {
            return Response.json({ items: own.map((phone_number) => ({ phone_number })), has_more: false });
        }
        if (`${method} ${pathname}` === 'POST /create-phone-number') return Response.json({ phone_number: '+14155550009' }, { status: 201 });
        const [, action, phone] = /^\/(get|delete)-phone-number\/(.+)$/.exec(pathname) ?? [];
        if (!action) return Response.json({}, { status: 404 });
        const found = own.indexOf(decodeURIComponent(phone));
        if (found < 0) return Response.json({}, { status: 422 });
        if (action === 'get') return Response.json({ phone_number: own[found] });
        own.splice(found, 1);
        return new Response(null, { status: 204 });
    }));
});

describe('syncing phone numbers', () => {
    it('removes one deleted in Retell and finds one in a client workspace', async () => {
        const result = await (await sync(request('POST'))).json();
        expect(result).toMatchObject({ synced: 1, updated: 1, removed: 1, failedProviders: [] });
        expect(active()).toEqual(['+15125550001', '+15125550003']);
    });

    it('removes nothing when one workspace key is refused, and says which provider failed', async () => {
        delete retell['client-key'];
        const result = await (await sync(request('POST'))).json();
        expect(result).toMatchObject({ removed: 0, failedProviders: ['Retell AI'] });
        expect(active()).toContain('+15125550002');
    });

    it('shows a released number again if it comes back', async () => {
        await sync(request('POST'));
        retell['agency-key'].push('+15125550002');
        await sync(request('POST'));
        expect(active()).toContain('+15125550002');
        expect(tables.phone_numbers).toHaveLength(3);
    });
});

describe('releasing a number', () => {
    const run = () => release(request('DELETE'), { params: Promise.resolve({ id: ID }) });

    it('really deletes it in Retell', async () => {
        expect((await run()).status).toBe(200);
        expect(retell['agency-key']).toEqual([]);
        expect(active()).toEqual(['+15125550002']);
    });

    it('keeps it on the dashboard when Retell refuses', async () => {
        refuse = true;
        const res = await run();
        expect(res.status).toBe(502);
        expect((await res.json()).error).toContain('still active');
        expect(active()).toContain('+15125550001');
    });
});

it('buys a number with the address and agent weight Retell accepts', async () => {
    const res = await buy(request('POST', { area_code: '415', agent_id: AGENT, provider: 'retell' }));
    expect(res.status).toBe(201);
    expect(requests).toEqual([{ call: 'POST /create-phone-number', body: { area_code: 415, inbound_agents: [{ agent_id: 'agent_ext', weight: 1 }] } }]);
    expect(tables.phone_numbers.at(-1)).toMatchObject({ phone_number: '+14155550009', external_id: '+14155550009' });
});
