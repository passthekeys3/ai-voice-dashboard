import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_MONTHLY', 'price_starter');
vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_GROWTH_MONTHLY', 'price_growth');

const mocks = vi.hoisted(() => ({ admin: true, update: vi.fn(), preview: vi.fn() }));
const fake = createFakeSupabase(() => ({ data: { subscription_id: 'sub_1' } }));

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ agency: { id: 'ag1', subscription_id: 'sub_1' } }),
    isBillingAdmin: () => mocks.admin,
}));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({
        subscriptions: {
            retrieve: async () => ({ id: 'sub_1', status: 'active', items: { data: [{ id: 'si_1', price: { id: 'price_starter' } }] } }),
            update: mocks.update,
        },
        invoices: { createPreview: mocks.preview },
    }),
}));

import { PATCH } from './route';
import { POST } from './preview/route';

const request = (body: object) => new NextRequest('http://localhost/api/billing/subscription', { method: 'POST', body: JSON.stringify(body) });
const saves = () => fake.on('agencies', 'update');

beforeEach(() => {
    mocks.admin = true;
    mocks.update.mockReset().mockResolvedValue({ status: 'active' });
    mocks.preview.mockReset().mockResolvedValue({ amount_due: 8000, total: 8000 });
    fake.queries.length = 0;
});

describe('changing plan', () => {
    it('previews without changing anything, then switches and saves the new plan', async () => {
        const price = await (await POST(request({ tier: 'growth' }))).json();
        expect(price.due_now_cents).toBe(8000);
        expect(mocks.update).not.toHaveBeenCalled();

        const res = await PATCH(request({ tier: 'growth', proration_date: price.proration_date }));
        expect(res.status).toBe(200);
        expect(mocks.update).toHaveBeenCalledTimes(1);
        expect(saves()[0].ops.find((o) => o.method === 'update')?.args[0]).toEqual({ subscription_price_id: 'price_growth', plan_type: 'self_service' });
    });

    it('will not switch without a previewed price, or for a plan that does not exist', async () => {
        expect((await PATCH(request({ tier: 'growth' }))).status).toBe(409);
        expect((await PATCH(request({ tier: 'free' }))).status).toBe(400);
        expect(mocks.update).not.toHaveBeenCalled();
        expect(saves()).toHaveLength(0);
    });

    it('is for the account owner only', async () => {
        mocks.admin = false;
        expect((await POST(request({ tier: 'growth' }))).status).toBe(403);
        expect((await PATCH(request({ tier: 'growth' }))).status).toBe(403);
        expect(mocks.preview).not.toHaveBeenCalled();
    });

    it('still resumes a cancelled subscription', async () => {
        expect((await PATCH(request({}))).status).toBe(200);
        expect(mocks.update).toHaveBeenCalledWith('sub_1', { cancel_at_period_end: false });
    });
});
