import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({}) }));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: vi.fn() }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

import { parseRetellWebhook } from './retell';

describe('parseRetellWebhook', () => {
    it.each([
        ['call_ended with no call', { event: 'call_ended' }],
        ['call_started with a null call', { event: 'call_started', call: null }],
        ['call_analyzed with no call', { event: 'call_analyzed' }],
        ['a transfer event with no call', { event: 'transfer_started' }],
        ['a transcript update with no call', { event: 'transcript_updated' }],
        ['a call without an id', { event: 'call_ended', call: { agent_id: 'a' } }],
    ])('acknowledges %s without throwing', (_label, payload) => {
        const out = parseRetellWebhook(JSON.stringify(payload), new Headers());
        expect(out.earlyReturn?.status).toBe(200);
    });

    it.each([['not json'], ['null'], ['1'], ['{}']])('acknowledges the body %s', (body) => {
        expect(() => parseRetellWebhook(body, new Headers())).not.toThrow();
        expect(parseRetellWebhook(body, new Headers()).earlyReturn?.status).toBe(200);
    });

    it('skips dedup for transcript_updated only', () => {
        const call = { call_id: 'c1', agent_id: 'a1', call_status: 'ongoing', start_timestamp: 1000 };
        const parse = (event: string) =>
            parseRetellWebhook(JSON.stringify({ event, call }), new Headers()).event;

        expect(parse('transcript_updated').skipDedup).toBe(true);
        for (const event of ['call_started', 'call_ended', 'call_analyzed', 'transfer_started']) {
            expect(parse(event).skipDedup).toBeFalsy();
        }
    });

    it('still parses a normal call_ended event', () => {
        const out = parseRetellWebhook(JSON.stringify({
            event: 'call_ended',
            call: {
                call_id: 'c1', agent_id: 'a1', call_type: 'phone_call', call_status: 'ended',
                start_timestamp: 1000, end_timestamp: 61000, transcript: 'hi',
            },
        }), new Headers());
        expect(out.earlyReturn).toBeUndefined();
        expect(out.event).toMatchObject({ externalCallId: 'c1', externalAgentId: 'a1', provider: 'retell', eventType: 'call_ended' });
    });
});

