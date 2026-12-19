import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({}) }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: vi.fn() }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

import { parseVapiWebhook } from './vapi';

describe('parseVapiWebhook', () => {
    it.each([
        ['an empty object', '{}'],
        ['null', 'null'],
        ['a number', '1'],
        ['a string', '"hello"'],
        ['a null message', '{"message":null}'],
        ['a non-object message', '{"message":"x"}'],
    ])('acknowledges %s without throwing', (_label, body) => {
        const out = parseVapiWebhook(body, new Headers());
        expect(out.earlyReturn?.status).toBe(200);
    });

    it('acknowledges invalid JSON', () => {
        const out = parseVapiWebhook('not json', new Headers());
        expect(out.earlyReturn?.status).toBe(200);
    });

    it('ignores event types it does not handle', () => {
        const out = parseVapiWebhook(JSON.stringify({ message: { type: 'hang' } }), new Headers());
        expect(out.earlyReturn?.status).toBe(200);
    });
});
