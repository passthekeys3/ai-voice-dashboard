import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

const createInvoice = vi.fn(async (..._args: unknown[]) => ({ id: 'in_1' }));
const client = {
    id: 'c1',
    name: 'C',
    stripe_customer_id: 'cus_1',
    billing_amount_cents: 5000,
    agencies: { stripe_connect_account_id: 'acct_1', stripe_connect_charges_enabled: true },
};
const fake = createFakeSupabase((table) => {
    if (table === 'clients') return { data: [client] };
    if (table === 'usage') return { data: { total_calls: 1, total_minutes: 2, total_cost_cents: 300 } };
    return { data: [] };
});

vi.hoisted(() => { process.env.CRON_SECRET = 'test-secret'; });
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({ invoiceItems: { create: async () => ({}) }, invoices: { create: createInvoice } }),
}));

import { POST } from './route';

describe('POST /api/cron/generate-invoices', () => {
    it('includes the pending items on both kinds of client invoice', async () => {
        await POST(new NextRequest('http://localhost/api/cron/generate-invoices', {
            method: 'POST',
            headers: { authorization: 'Bearer test-secret' },
        }));
        expect(createInvoice).toHaveBeenCalledTimes(2);
        for (const [params] of createInvoice.mock.calls) {
            expect(params).toMatchObject({ pending_invoice_items_behavior: 'include' });
        }
    });
});
