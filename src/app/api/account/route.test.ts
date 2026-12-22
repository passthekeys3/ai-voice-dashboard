import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';

let fake: ReturnType<typeof createFakeSupabase>;
let role: string;
let agencyDelete: Result;
let order: string[];
const cancel = vi.fn();
const retrieve = vi.fn();

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({
        id: 'owner',
        profile: { role },
        agency: { id: 'ag1', subscription_id: 'sub_agency', stripe_connect_account_id: 'acct_1' },
    }),
    isBillingAdmin: (u: { profile: { role: string } }) => u.profile.role === 'agency_admin',
}));
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        from: (table: string) => fake.client.from(table),
        auth: { admin: { deleteUser: async (id: string) => { order.push(`user:${id}`); return { error: null }; } } },
    }),
}));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({ subscriptions: { cancel, retrieve } }),
}));

import { DELETE } from './route';

function respond(table: string, ops: RecordedOp[]) {
    if (table === 'profiles') return { data: [{ id: 'owner' }, { id: 'member' }] };
    if (table === 'clients') return { data: [{ id: 'c1', stripe_subscription_id: 'sub_client' }] };
    if (table === 'agencies' && ops.some((o) => o.method === 'delete')) {
        order.push('agency');
        return agencyDelete;
    }
    return {};
}

const remove = () => DELETE(new NextRequest('http://localhost/api/account', {
    method: 'DELETE',
    body: JSON.stringify({ confirmation: 'DELETE' }),
}));

beforeEach(() => {
    fake = createFakeSupabase(respond);
    role = 'agency_admin';
    agencyDelete = {};
    order = [];
    cancel.mockReset().mockResolvedValue({});
    retrieve.mockReset().mockResolvedValue({ status: 'active' });
});

describe('DELETE /api/account', () => {
    it('refuses a team member', async () => {
        role = 'agency_member';
        expect((await remove()).status).toBe(403);
        expect(cancel).not.toHaveBeenCalled();
        expect(order).toEqual([]);
    });

    it('deletes the agency before any login, owner last', async () => {
        expect((await remove()).status).toBe(200);
        expect(cancel).toHaveBeenCalledWith('sub_client', {}, { stripeAccount: 'acct_1' });
        expect(order).toEqual(['agency', 'user:member', 'user:owner']);
        expect(fake.on('api_trigger_log', 'delete')).toHaveLength(1);
    });

    it('keeps every login when the agency delete fails', async () => {
        agencyDelete = { error: { code: '23503' } };
        expect((await remove()).status).toBeGreaterThanOrEqual(400);
        expect(order).toEqual(['agency']);
    });

    it.each(['sub_agency', 'sub_client'])('deletes nothing when %s cannot be canceled', async (id) => {
        cancel.mockImplementation(async (sub: string) => { if (sub === id) throw new Error('down'); });
        const res = await remove();
        expect(res.status).toBe(502);
        expect((await res.json()).error.message).toContain('nothing was deleted');
        expect(order).toEqual([]);
        expect(fake.on('api_trigger_log')).toHaveLength(0);
    });

    it('counts a subscription Stripe does not have as canceled', async () => {
        cancel.mockRejectedValue(Object.assign(new Error('No such subscription'), { code: 'resource_missing' }));
        expect((await remove()).status).toBe(200);
    });

    it('counts an already canceled subscription as canceled', async () => {
        cancel.mockRejectedValue(new Error('already canceled'));
        retrieve.mockResolvedValue({ status: 'canceled' });
        expect((await remove()).status).toBe(200);
    });
});
