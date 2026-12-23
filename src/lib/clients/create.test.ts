import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import { ClientLimitError, ClientSaveError, ExtraClientPriceError, createClientAccount } from './create';

vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_MONTHLY', 'price_starter');

const paid = { id: 'a1', subscription_id: 'sub_1', subscription_price_id: 'price_starter', subscription_status: 'active' as const };
const client = { name: 'New Co', email: 'new@x.test' };

function setup(count: number, countError: unknown = null) {
    const db = createFakeSupabase((_table, ops) => ops.some((o) => o.method === 'insert')
        ? { data: { id: 'c1', name: 'New Co' } }
        : { count, error: countError });
    return { supabase: db.client as unknown as SupabaseClient, inserts: () => db.on('clients', 'insert').length };
}

describe('createClientAccount', () => {
    it('adds a client the plan includes without asking about price', async () => {
        const { supabase, inserts } = setup(2);
        await createClientAccount(supabase, paid, client);
        expect(inserts()).toBe(1);
    });

    it('adds an extra client only at the price the user agreed to', async () => {
        const { supabase, inserts } = setup(3);
        for (const price of [undefined, null, 12]) {
            await expect(createClientAccount(supabase, paid, { ...client, extra_client_price: price })).rejects.toThrow(ExtraClientPriceError);
        }
        expect(inserts()).toBe(0);
        await createClientAccount(supabase, paid, { ...client, extra_client_price: 15 });
        expect(inserts()).toBe(1);
    });

    it('stops a free trial at its limit, whatever price is sent', async () => {
        const { supabase, inserts } = setup(25);
        const trial = { ...paid, subscription_id: null, subscription_price_id: 'trial_agency', subscription_status: 'trialing' as const };
        await expect(createClientAccount(supabase, trial, { ...client, extra_client_price: 10 })).rejects.toThrow(ClientLimitError);
        expect(inserts()).toBe(0);
    });

    it('adds nothing when the clients can\'t be counted', async () => {
        const { supabase, inserts } = setup(0, { code: 'X', message: 'down' });
        await expect(createClientAccount(supabase, paid, client)).rejects.toThrow(ClientSaveError);
        expect(inserts()).toBe(0);
    });
});
