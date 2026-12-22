import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import type { WebhookAdapterOutput } from './adapters/types';

let poolKey: string | null;
const pipeline = vi.fn();
const fake = createFakeSupabase((table) => (table === 'agents'
    ? { data: { id: 'a1', name: 'Agent', client_id: 'c1', agency_id: 'ag1', webhook_url: null } }
    : {}));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => poolKey }));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({ source: { retell: 'client' } }),
    getProviderKey: () => 'client-key',
}));
vi.mock('@/lib/webhooks/post-process', () => ({
    runPostProcessingPipeline: (_supabase: unknown, call: unknown) => pipeline(call),
    processCallAnalyzed: vi.fn(),
}));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: vi.fn() }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

import { handleWebhookEvent } from './handler';

/** A finished call whose signature was made with `signedWith` */
const deliver = (signedWith: string) => handleWebhookEvent({
    event: { eventType: 'call_ended', provider: 'retell', externalAgentId: 'x', externalCallId: 'call_1', dedupKey: 'd', status: 'completed', durationSeconds: 60 },
    verifySignature: (key: string) => key === signedWith,
} as unknown as WebhookAdapterOutput);
const billedTo = () => pipeline.mock.calls[0][0].resolvedKeySource.retell;

beforeEach(() => { poolKey = 'pool-key'; pipeline.mockClear(); });

describe('a call webhook signed by the workspace we provide', () => {
    it('is accepted and billed per minute even if the client has its own key', async () => {
        expect((await deliver('pool-key')).status).toBe(200);
        expect(billedTo()).toBe('platform');
    });

    it('is not billed when the client\'s own key signed it', async () => {
        expect((await deliver('client-key')).status).toBe(200);
        expect(billedTo()).toBe('client');
    });

    it('is rejected when no key matches', async () => {
        expect((await deliver('stranger')).status).toBe(401);
        poolKey = null;
        expect((await deliver('pool-key')).status).toBe(401);
        expect(pipeline).not.toHaveBeenCalled();
    });
});
