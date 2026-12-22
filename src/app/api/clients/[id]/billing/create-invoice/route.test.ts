import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

const createInvoice = vi.fn(async (..._args: unknown[]) => ({ id: 'in_1' }));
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
        invoiceItems: { create: async () => ({}) },
        invoices: { create: createInvoice, finalizeInvoice: async () => ({ id: 'in_1', status: 'open' }) },
    }),
}));

import { POST } from './route';

describe('POST /api/clients/[id]/billing/create-invoice', () => {
    it('includes the pending item on the invoice', async () => {
        const id = '00000000-0000-4000-8000-000000000000';
        const res = await POST(
            new NextRequest('http://localhost/x', { method: 'POST', body: '{}' }),
            { params: Promise.resolve({ id }) }
        );
        expect(res.status).toBe(200);
        expect(createInvoice.mock.calls[0][0]).toMatchObject({ pending_invoice_items_behavior: 'include' });
    });
});
