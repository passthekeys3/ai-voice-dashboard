import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

const createInvoice = vi.fn(async (..._args: unknown[]) => ({ id: 'in_1' }));
const createItem = vi.fn(async (..._args: unknown[]) => ({}));
const finalizeInvoice = vi.fn(async (..._args: unknown[]) => ({ id: 'in_1', status: 'open' }));
const fake = createFakeSupabase((table) => table === 'clients'
    ? { data: { id: 'c1', name: 'C', stripe_customer_id: 'cus_1', billing_amount_cents: 5000 } }
    : { data: { stripe_connect_account_id: 'acct_1', stripe_connect_charges_enabled: true } });

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ agency: { id: 'ag1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({
        invoiceItems: { create: createItem },
        invoices: { create: createInvoice, finalizeInvoice },
    }),
}));

import { POST } from './route';

const post = () => POST(
    new NextRequest('http://localhost/x', { method: 'POST', body: '{}' }),
    { params: Promise.resolve({ id: '00000000-0000-4000-8000-000000000000' }) }
);

describe('POST /api/clients/[id]/billing/create-invoice', () => {
    beforeEach(() => vi.clearAllMocks());

    it('attaches the charge to the invoice it finalizes', async () => {
        expect((await post()).status).toBe(200);
        expect(createItem.mock.calls[0][0]).toMatchObject({ invoice: 'in_1', amount: 5000 });
        expect(finalizeInvoice).toHaveBeenCalledWith('in_1', { auto_advance: true }, { stripeAccount: 'acct_1' });
    });

    it('leaves only an unsent draft behind when adding the charge fails', async () => {
        createItem.mockRejectedValueOnce(new Error('network'));
        expect((await post()).status).toBeGreaterThanOrEqual(500);
        expect(createInvoice.mock.calls[0][0]).toMatchObject({ auto_advance: false });
        expect(finalizeInvoice).not.toHaveBeenCalled();
    });
});
