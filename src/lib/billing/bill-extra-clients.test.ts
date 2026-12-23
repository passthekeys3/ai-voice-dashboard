import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import { billExtraClients } from './bill-extra-clients';
import { countExtraClients, getClientAllowance } from './extra-clients';

vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_MONTHLY', 'price_starter');
vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_YEARLY', 'price_starter_year');
vi.stubEnv('STRIPE_PRICE_MANAGED_GROWTH_MONTHLY', 'price_managed_growth');

const JAN_1 = new Date('2027-01-01T06:00:00Z');
const starter = {
    id: 'a1', name: 'Agency', stripe_customer_id: 'cus_1', subscription_id: 'sub_1', subscription_status: 'active' as const,
    subscription_price_id: 'price_starter', subscription_cancel_at_period_end: false, subscription_current_period_end: '2027-01-20T00:00:00Z',
};

function setup(agency: Record<string, unknown>, clients: number | null, items: Record<string, unknown>[] = []) {
    const db = createFakeSupabase((table) => table === 'agencies' ? { data: [agency] } : { count: clients, error: clients === null ? { code: 'X' } : null });
    const createItem = vi.fn(async (params: Record<string, unknown>, _options?: unknown) => {
        const item = { invoice: null, ...params };
        items.push(item);
        return item;
    });
    const createInvoice = vi.fn(async (_params: unknown, _options?: unknown) => ({ id: 'in_1' }));
    const stripe = {
        invoiceItems: { list: async () => ({ data: items }), create: createItem },
        invoices: { create: createInvoice },
    } as unknown as Stripe;
    const run = (now = JAN_1) => billExtraClients(db.client as unknown as SupabaseClient, stripe, now);
    return { run, createItem, createInvoice };
}

describe('getClientAllowance', () => {
    it('sells extra clients only on a paid plan', () => {
        expect(getClientAllowance(starter)).toEqual({ included: 3, extraPrice: 15, yearly: false });
        expect(getClientAllowance({ ...starter, subscription_price_id: 'price_starter_year' })).toEqual({ included: 3, extraPrice: 15, yearly: true });
        expect(getClientAllowance({ ...starter, subscription_price_id: 'price_managed_growth' })).toEqual({ included: 10, extraPrice: 17, yearly: false });
    });

    it('has a limit but no price for trials, beta accounts and unpaid plans', () => {
        for (const change of [
            { subscription_price_id: 'trial_agency', subscription_id: null },
            { subscription_price_id: 'beta_agency' },
            { subscription_id: null },
            { subscription_status: 'past_due' as const },
        ]) expect(getClientAllowance({ ...starter, ...change })?.extraPrice).toBeNull();
    });

    it('has no limit without a known plan', () => {
        expect(getClientAllowance({ ...starter, subscription_price_id: null })).toBeNull();
    });

    it('counts only clients beyond the plan', () => {
        expect([0, 3, 4, 10].map((n) => countExtraClients(n, 3))).toEqual([0, 0, 1, 7]);
    });
});

describe('billExtraClients', () => {
    beforeEach(() => {
        vi.spyOn(console, 'info').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('adds the charge to a monthly plan\'s next bill', async () => {
        const { run, createItem, createInvoice } = setup(starter, 5);
        expect(await run()).toMatchObject([{ agencyId: 'a1', status: 'invoiced', amount: 3000 }]);
        expect(createItem.mock.calls[0][0]).toMatchObject({
            customer: 'cus_1', subscription: 'sub_1', amount: 3000, description: '2 extra clients at $15 each, January 2027',
        });
        expect(createInvoice).not.toHaveBeenCalled();
    });

    it('bills a yearly plan right away, not at next year\'s renewal', async () => {
        const { run, createInvoice } = setup({ ...starter, subscription_price_id: 'price_starter_year' }, 4);
        expect(await run()).toMatchObject([{ status: 'invoiced', amount: 1500 }]);
        expect(createInvoice.mock.calls[0][0]).toMatchObject({
            customer: 'cus_1', subscription: 'sub_1', pending_invoice_items_behavior: 'include', auto_advance: true,
        });
    });

    it('never charges twice for a month, however late it is rerun', async () => {
        const { run, createItem } = setup(starter, 5);
        await run();
        expect(await run(new Date('2027-01-15T06:00:00Z'))).toMatchObject([{ status: 'already_invoiced' }]);
        expect(createItem).toHaveBeenCalledTimes(1);
        await run(new Date('2027-02-01T06:00:00Z'));
        expect(createItem).toHaveBeenCalledTimes(2);
    });

    it('finishes a yearly charge that stopped before its invoice, but only once', async () => {
        const item = { amount: 1500, invoice: null as string | null, metadata: { extra_clients_month: '2027-01' } };
        const { run, createItem, createInvoice } = setup({ ...starter, subscription_price_id: 'price_starter_year' }, 4, [item]);
        await run();
        expect(createItem).not.toHaveBeenCalled();
        expect(createInvoice).toHaveBeenCalledTimes(1);
        item.invoice = 'in_1';
        expect(await run()).toMatchObject([{ status: 'already_invoiced' }]);
        expect(createInvoice).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['within the plan', {}, 3],
        ['on a free trial', { subscription_price_id: 'trial_agency' }, 30],
        ['on a beta account', { subscription_price_id: 'beta_agency' }, 30],
        ['cancelled and ending this month', { subscription_cancel_at_period_end: true }, 5],
    ])('charges nothing when %s', async (_name, change, clients) => {
        const { run, createItem } = setup({ ...starter, ...change }, clients);
        expect(await run()).toEqual([]);
        expect(createItem).not.toHaveBeenCalled();
    });

    it('still charges a cancelled plan that runs past this month', async () => {
        const { run } = setup({ ...starter, subscription_cancel_at_period_end: true, subscription_current_period_end: '2027-06-01T00:00:00Z' }, 4);
        expect(await run()).toMatchObject([{ status: 'invoiced' }]);
    });

    it('reports an error instead of charging when clients can\'t be counted', async () => {
        const { run, createItem } = setup(starter, null);
        expect(await run()).toMatchObject([{ status: 'error' }]);
        expect(createItem).not.toHaveBeenCalled();
    });
});
