import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import { isCrmKey } from '@/lib/triggers/crm-key';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const AGENT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
let fake: ReturnType<typeof createFakeSupabase>;
let admin: boolean;
let tierError: string | null;
let agent: Record<string, unknown> | null;
let integrations: Record<string, Record<string, unknown>>;

vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => ({ agency: { id: AGENCY_ID } }), isAgencyAdmin: () => admin }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => tierError }));

const { PATCH } = await import('./route');
const patch = (body: unknown) => PATCH(new NextRequest('https://app.test/api/integrations/call-trigger', { method: 'PATCH', body: JSON.stringify(body) }));
const savedValue = () => (fake.on('agencies', 'update')[0]?.ops.find((o) => o.method === 'update')!.args[0] as { integrations: typeof integrations }).integrations;

beforeEach(() => {
    admin = true;
    tierError = null;
    agent = { id: AGENT_ID, provider: 'retell' };
    integrations = { ghl: { enabled: true, access_token: 'enc:token' }, slack: { enabled: true } };
    fake = createFakeSupabase((table, ops) =>
        table === 'agents' ? { data: agent } : ops.some((o) => o.method === 'update') ? {} : { data: { integrations } });
});

describe('PATCH /api/integrations/call-trigger', () => {
    it('switches on with a new key, stores only its hash and keeps the connection', async () => {
        const body = await (await patch({ provider: 'ghl', enabled: true, default_agent_id: AGENT_ID })).json();
        const saved = savedValue();
        const config = saved.ghl.trigger_config as { key_hash: string };
        expect(isCrmKey(body.key, config.key_hash)).toBe(true);
        expect(JSON.stringify(saved)).not.toContain(body.key);
        expect(saved).toMatchObject({ ghl: { access_token: 'enc:token', trigger_config: { enabled: true, default_agent_id: AGENT_ID } }, slack: { enabled: true } });
    });

    it('keeps the key when switched off and on again, and replaces it on request', async () => {
        integrations.ghl.trigger_config = { enabled: false, default_agent_id: AGENT_ID, key_hash: 'old', key_hint: '1234' };
        const again = await (await patch({ provider: 'ghl', enabled: true })).json();
        expect(again).toEqual({ enabled: true, default_agent_id: AGENT_ID, key_hint: '1234' });
        const replaced = await (await patch({ provider: 'ghl', new_key: true })).json();
        expect(replaced.key).toMatch(/^crm_/);
        expect(replaced.key_hint).toBe(replaced.key.slice(-4));
    });

    it.each([
        ['no agent chosen', 400, () => {}, { provider: 'ghl', enabled: true }],
        ["another agency's agent", 404, () => { agent = null; }, { provider: 'ghl', enabled: true, default_agent_id: AGENT_ID }],
        ['an ElevenLabs agent', 400, () => { agent!.provider = 'elevenlabs'; }, { provider: 'ghl', enabled: true, default_agent_id: AGENT_ID }],
        ['an unknown CRM', 400, () => {}, { provider: 'slack', enabled: true }],
        ['a client user', 401, () => { admin = false; }, { provider: 'ghl', enabled: false }],
        ['a plan without CRMs', 403, () => { tierError = 'Growth plan needed'; }, { provider: 'ghl', enabled: false }],
    ] as const)('refuses %s', async (_name, status, prepare, body) => {
        prepare();
        expect((await patch(body)).status).toBe(status);
        expect(fake.on('agencies', 'update')).toHaveLength(0);
    });
});
