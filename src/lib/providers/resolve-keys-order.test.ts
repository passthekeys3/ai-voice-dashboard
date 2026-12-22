import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

let poolKey: string | null;
let agency: Record<string, unknown>;
const client = { retell_api_key: 'client-key' };
const ensureWorkspace = vi.fn(async () => { poolKey = 'pool-key'; return { assigned: true }; });
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => poolKey, ensureWorkspace: () => ensureWorkspace() }));

import { resolveKeysForNewAgent, resolveProviderApiKeys } from './resolve-keys';

const supabase = createFakeSupabase((table) => ({ data: table === 'agencies' ? agency : client })).client as unknown as SupabaseClient;
const retell = async (clientId?: string, options?: { sharedKeys?: boolean }) => {
    const keys = await resolveProviderApiKeys(supabase, 'ag1', clientId, options);
    return [keys.retell_api_key, keys.source.retell];
};

beforeEach(() => {
    vi.stubEnv('PLATFORM_RETELL_API_KEY', 'env-key');
    poolKey = 'pool-key';
    agency = { plan_type: 'self_service', retell_api_key: 'agency-key' };
    ensureWorkspace.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('which Retell key is used', () => {
    it('self-service: client, then agency, then pool, then the shared key', async () => {
        expect(await retell('c1')).toEqual(['client-key', 'client']);
        expect(await retell()).toEqual(['agency-key', 'agency']);
        agency.retell_api_key = null;
        expect(await retell()).toEqual(['pool-key', 'platform']);
        poolKey = null;
        expect(await retell()).toEqual(['env-key', 'platform']);
    });

    it('managed: pool, then the shared key, then their own', async () => {
        agency.plan_type = 'managed';
        expect(await retell('c1')).toEqual(['pool-key', 'platform']);
        poolKey = null;
        expect(await retell('c1')).toEqual(['env-key', 'platform']);
        vi.stubEnv('PLATFORM_RETELL_API_KEY', '');
        expect(await retell('c1')).toEqual(['client-key', 'client']);
        expect(await retell()).toEqual(['agency-key', 'agency']);
    });

    it('leaves the shared key out when asked to', async () => {
        agency.retell_api_key = null;
        poolKey = null;
        expect(await retell(undefined, { sharedKeys: false })).toEqual([null, null]);
    });
});

describe('resolveKeysForNewAgent', () => {
    it('asks for a workspace only when there is no key at all', async () => {
        await resolveKeysForNewAgent(supabase, 'ag1');
        expect(ensureWorkspace).not.toHaveBeenCalled();

        vi.stubEnv('PLATFORM_RETELL_API_KEY', '');
        agency = { plan_type: 'managed', retell_api_key: null };
        poolKey = null;
        expect((await resolveKeysForNewAgent(supabase, 'ag1')).retell_api_key).toBe('pool-key');
        expect(ensureWorkspace).toHaveBeenCalledTimes(1);
    });
});
