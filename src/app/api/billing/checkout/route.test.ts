import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

let fake: ReturnType<typeof createFakeSupabase>;
let agency: Record<string, unknown>;
const createSession = vi.fn(async () => ({ id: 'cs_1', url: 'https://checkout.test' }));

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ email: 'owner@example.test', agency: { id: 'ag1' } }),
    isBillingAdmin: () => true,
}));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/billing/tiers', () => ({
    getTierDefinition: () => ({ priceId: 'price_1' }),
    getPriceId: () => 'price_1',
    getMeteredPriceId: () => undefined,
}));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({ checkout: { sessions: { create: createSession } } }),
}));

import { POST } from './route';

const checkout = () => POST(new NextRequest('http://localhost/api/billing/checkout', {
    method: 'POST',
    body: JSON.stringify({ tier: 'starter' }),
}));

beforeEach(() => {
    createSession.mockClear();
    agency = { id: 'ag1', name: 'A', stripe_customer_id: 'cus_1' };
    fake = createFakeSupabase(() => ({ data: agency }));
});

describe('POST /api/billing/checkout with an existing subscription', () => {
    it.each(['past_due', 'unpaid', 'paused'])('blocks a second subscription when %s', async (status) => {
        Object.assign(agency, { subscription_id: 'sub_1', subscription_status: status });
        const res = await checkout();
        expect(res.status).toBe(400);
        expect((await res.json()).error).toContain('billing portal');
        expect(createSession).not.toHaveBeenCalled();
    });

    it.each([
        ['on the free trial with no Stripe subscription', null, 'trialing'],
        ['whose subscription was canceled', null, 'canceled'],
        ['past due with no Stripe subscription', null, 'past_due'],
    ])('lets an agency %s check out', async (_name, id, status) => {
        Object.assign(agency, { subscription_id: id, subscription_status: status });
        expect((await checkout()).status).toBe(200);
        expect(createSession).toHaveBeenCalled();
    });
});
