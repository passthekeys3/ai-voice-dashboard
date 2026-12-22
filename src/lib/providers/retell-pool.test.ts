import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createFakeSupabase, type RecordedOp } from '@/lib/dnc/testing/fake-supabase';

let fake: ReturnType<typeof createFakeSupabase>;
let agency: Record<string, unknown> | null;
let current: { id: string } | null;
let ready: number;
let insertError: { code: string } | null;
let agents: unknown[];
const rpc = vi.fn();
const sendEmail = vi.fn(async (_email: { to: string[]; subject: string; html: string }) => true);
const retrieve = vi.fn();

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ ...fake.client, rpc }) }));
vi.mock('@/lib/email/send', () => ({ sendEmail: (email: never) => sendEmail(email) }));
vi.mock('@/lib/stripe', () => ({ getStripe: () => ({ subscriptions: { retrieve } }) }));
vi.mock('@/lib/shared-rate-limit', () => ({ checkSharedRateLimit: async () => ({ allowed: true }) }));
vi.mock('@/lib/providers/retell', () => ({
    listRetellAgentSummaries: async (key: string) => { if (key === 'key_bad') throw new Error('401'); return agents; },
    listRetellPhoneNumbers: async () => [],
}));

import { addWorkspace, ensureWorkspace, getPoolKey, syncWorkspaceWithSubscription } from './retell-pool';
import { encrypt } from '@/lib/crypto';

const has = (ops: RecordedOp[], method: string) => ops.some((o) => o.method === method);
const plan = (usage_type: string) => ({ items: { data: [{ price: { recurring: { usage_type: 'licensed' } } }, { price: { recurring: { usage_type } } }] } });

beforeEach(() => {
    vi.stubEnv('ADMIN_EMAILS', 'admin@example.test');
    vi.stubEnv('ENCRYPTION_KEY', 'test-secret');
    agency = {
        name: 'Acme', plan_type: 'managed', subscription_status: 'active',
        subscription_id: 'sub_1', stripe_customer_id: 'cus_1', retell_api_key: null,
    };
    current = null;
    ready = 4;
    insertError = null;
    agents = [];
    rpc.mockReset().mockResolvedValue({ data: [{ workspace_id: 'w1', is_new: true }], error: null });
    retrieve.mockReset().mockResolvedValue(plan('metered'));
    sendEmail.mockClear();
    fake = createFakeSupabase((table, ops) => {
        if (table === 'agencies') return { data: agency };
        if (has(ops, 'insert')) return { error: insertError };
        if (has(ops, 'in')) return { data: current ? [{ agency_id: 'ag1', encrypted_key: encrypt('key_pool') }] : [] };
        const select = ops[0].args;
        if ((select[1] as { head?: boolean } | undefined)?.head) return { count: ready };
        return { data: select[0] === 'label' ? { label: 'Pool 1' } : current };
    });
});
afterEach(() => vi.unstubAllEnvs());

describe('ensureWorkspace', () => {
    it('gives a paying managed customer a workspace and tells the admin what to do', async () => {
        expect(await ensureWorkspace('ag1')).toEqual({ assigned: true, isNew: true });
        expect(rpc).toHaveBeenCalledWith('assign_retell_workspace', { p_agency_id: 'ag1' });
        expect(sendEmail).toHaveBeenCalledTimes(1);
        const email = sendEmail.mock.calls[0][0];
        expect(email.to).toEqual(['admin@example.test']);
        expect(email.html).toContain('add credits');
        expect(email.html).toContain('4 left');
    });

    it('asks for more when two or fewer are left', async () => {
        ready = 2;
        await ensureWorkspace('ag1');
        expect(sendEmail.mock.calls[0][0].html).toContain('Please add more');
    });

    it('does nothing for a customer who has one', async () => {
        current = { id: 'w1' };
        expect(await ensureWorkspace('ag1')).toEqual({ assigned: true, isNew: false });
        expect(rpc).not.toHaveBeenCalled();
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it.each([
        ['self-service', { plan_type: 'self_service' }],
        ['trial', { subscription_status: 'trialing' }],
        ['canceled', { subscription_status: 'canceled' }],
    ])('never uses one up on a %s customer, and sends no email', async (_name, change) => {
        Object.assign(agency!, change);
        expect((await ensureWorkspace('ag1')).assigned).toBe(false);
        expect(rpc).not.toHaveBeenCalled();
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it.each([
        ['has no per-minute price', () => { retrieve.mockResolvedValue(plan('licensed')); }],
        ['is missing', () => { agency!.subscription_id = null; }],
    ])('refuses and alerts when the subscription %s, as minutes would be free', async (_name, breakIt) => {
        breakIt();
        expect((await ensureWorkspace('ag1')).assigned).toBe(false);
        expect(rpc).not.toHaveBeenCalled();
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it('refuses a customer with their own Retell key', async () => {
        agency!.retell_api_key = 'own';
        expect((await ensureWorkspace('ag1')).assigned).toBe(false);
        expect(rpc).not.toHaveBeenCalled();
    });

    it('lets the admin choose a self-service customer, with the same billing check', async () => {
        agency!.plan_type = 'self_service';
        expect(await ensureWorkspace('ag1', { manual: true })).toEqual({ assigned: true, isNew: true });
        retrieve.mockResolvedValue(plan('licensed'));
        expect((await ensureWorkspace('ag1', { manual: true })).assigned).toBe(false);
    });

    it('alerts when none are left', async () => {
        rpc.mockResolvedValue({ data: [], error: null });
        expect((await ensureWorkspace('ag1')).assigned).toBe(false);
        expect(sendEmail.mock.calls[0][0].subject).toContain('waiting');
    });

    it('still reports the assignment when the email fails', async () => {
        sendEmail.mockRejectedValueOnce(new Error('down'));
        expect(await ensureWorkspace('ag1')).toEqual({ assigned: true, isNew: true });
    });
});

describe('syncWorkspaceWithSubscription', () => {
    it('flags a workspace left with a customer who stopped paying', async () => {
        agency!.subscription_status = 'canceled';
        current = { id: 'w1' };
        await syncWorkspaceWithSubscription('ag1');
        expect(sendEmail.mock.calls[0][0].subject).toContain('stopped paying');
    });

    it('is silent when a customer without one stops paying', async () => {
        agency!.subscription_status = 'canceled';
        await syncWorkspaceWithSubscription('ag1');
        expect(sendEmail).not.toHaveBeenCalled();
    });
});

describe('getPoolKey', () => {
    it('decrypts the assigned key, and is null without one', async () => {
        expect(await getPoolKey('ag1')).toBeNull();
        current = { id: 'w1' };
        expect(await getPoolKey('ag1')).toBe('key_pool');
    });
});

describe('addWorkspace', () => {
    const inserted = () => fake.on('retell_workspaces', 'insert').map((q) => q.ops[0].args[0] as Record<string, string>);

    it('stores the key encrypted', async () => {
        expect(await addWorkspace('Pool 1', 'key_secret1234')).toBeNull();
        const [row] = inserted();
        expect(row.last4).toBe('1234');
        expect(row.encrypted_key).toMatch(/^enc:/);
        expect(JSON.stringify(row)).not.toContain('key_secret');
    });

    it('refuses a key Retell rejects, and a workspace that is not empty', async () => {
        expect(await addWorkspace('Pool 1', 'key_bad')).toContain('did not accept');
        agents = [{}];
        expect(await addWorkspace('Pool 1', 'key_ok')).toContain('not empty');
        expect(inserted()).toHaveLength(0);
    });

    it('says when the key was already added', async () => {
        insertError = { code: '23505' };
        expect(await addWorkspace('Pool 1', 'key_ok')).toContain('already added');
    });
});
