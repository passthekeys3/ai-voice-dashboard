import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sign } from 'retell-sdk';

const upsert = vi.fn(async (_row: Record<string, unknown>, _options?: { ignoreDuplicates?: boolean }) => ({ error: null }));
const selectMetadata = vi.fn(async () => ({ data: null as { metadata: Record<string, unknown> } | null }));
const insertEvent = vi.fn(async (_row: { event_id: string }): Promise<{ error: { code: string } | null }> => ({ error: null }));

// A tiny in-memory `calls` table for the transcript tests
const rows = new Map<string, Record<string, unknown>>();
const update = (values: Record<string, unknown>) => {
    let externalId = '';
    const query = {
        eq: (_column: string, value: string) => { externalId = value; return query; },
        in: (_column: string, statuses: string[]) => ({
            select: async () => {
                const row = rows.get(externalId);
                if (!row || !statuses.includes(row.status as string)) return { data: [], error: null };
                Object.assign(row, values);
                return { data: [{ id: externalId }], error: null };
            },
        }),
    };
    return query;
};

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: (table: string) => {
            if (table === 'agents') {
                return {
                    select: () => ({
                        eq: () => ({
                            eq: () => ({
                                single: async () => ({
                                    data: { id: 'agent-1', name: 'Agent', client_id: null, agency_id: 'agency-1', webhook_url: null },
                                    error: null,
                                }),
                            }),
                        }),
                    }),
                };
            }
            if (table === 'webhook_events') return { insert: insertEvent };
            return { upsert, update, select: () => ({ eq: () => ({ maybeSingle: selectMetadata }) }) };
        },
    }),
}));
vi.mock('@/lib/providers/resolve-keys', () => ({
    resolveProviderApiKeys: async () => ({ retell_api_key: 'key_test', source: { retell: 'agency' } }),
    getProviderKey: () => 'key_test',
}));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null }));
vi.mock('@/lib/webhooks/post-process', () => ({ runPostProcessingPipeline: vi.fn() }));
const { broadcast } = vi.hoisted(() => ({
    broadcast: vi.fn(async (_update: { callId: string; transcript: string }) => {}),
}));
vi.mock('@/lib/realtime/broadcast', () => ({ broadcastTranscriptUpdate: broadcast }));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));

const { handleWebhookEvent } = await import('./handler');
const { parseRetellWebhook } = await import('./adapters/retell');

const body = JSON.stringify({
    event: 'call_ended',
    call: {
        call_id: 'call_1',
        agent_id: 'ext_agent_1',
        call_type: 'phone_call',
        call_status: 'ended',
        start_timestamp: 1_700_000_000_000,
        end_timestamp: 1_700_000_060_000,
        direction: 'inbound',
    },
});

function headers(signature?: string) {
    const h = new Headers();
    if (signature) h.set('x-retell-signature', signature);
    return h;
}

describe('Retell webhook signature verification', () => {
    beforeEach(() => {
        upsert.mockClear();
        insertEvent.mockClear();
    });

    it('accepts a payload signed with the agency key', async () => {
        const signature = await sign(body, 'key_test');
        const res = await handleWebhookEvent(parseRetellWebhook(body, headers(signature)));

        expect(res.status).toBe(200);
        expect(upsert).toHaveBeenCalledOnce();
    });

    it('rejects a tampered payload with 401 and writes nothing', async () => {
        const signature = await sign(body, 'key_test');
        const tampered = body.replace('"ended"', '"error"');
        const res = await handleWebhookEvent(parseRetellWebhook(tampered, headers(signature)));

        expect(res.status).toBe(401);
        expect(insertEvent).not.toHaveBeenCalled();
        expect(upsert).not.toHaveBeenCalled();
    });

    it('rejects a payload signed with a different key', async () => {
        const signature = await sign(body, 'someone_elses_key');
        const res = await handleWebhookEvent(parseRetellWebhook(body, headers(signature)));

        expect(res.status).toBe(401);
        expect(upsert).not.toHaveBeenCalled();
    });

    it('rejects a request with no signature header', async () => {
        const res = await handleWebhookEvent(parseRetellWebhook(body, headers()));

        expect(res.status).toBe(401);
        expect(upsert).not.toHaveBeenCalled();
    });
});

describe('call_ended metadata merge', () => {
    beforeEach(() => {
        upsert.mockClear();
        selectMetadata.mockReset();
    });

    it('keeps extracted and transfers already stored on the call', async () => {
        selectMetadata.mockResolvedValue({ data: { metadata: {
            extracted: { caller_email: 'a@b.com' }, transfers: [{ status: 'ended' }], old_key: 1,
        } } });
        const withMeta = JSON.stringify({
            event: 'call_ended',
            call: { ...JSON.parse(body).call, metadata: { extracted: 'spoofed', new_key: 2 } },
        });
        const signature = await sign(withMeta, 'key_test');
        await handleWebhookEvent(parseRetellWebhook(withMeta, headers(signature)));

        const record = (upsert.mock.calls[0] as unknown as [Record<string, unknown>])[0];
        expect(record.metadata).toEqual({
            extracted: { caller_email: 'a@b.com' }, transfers: [{ status: 'ended' }], old_key: 1, new_key: 2,
        });
    });
});

describe('Retell transcript_updated', () => {
    beforeEach(() => {
        rows.clear();
        broadcast.mockClear();
        upsert.mockReset();
        upsert.mockImplementation(async (row, options) => {
            const id = row.external_id as string;
            if (!(rows.has(id) && options?.ignoreDuplicates)) rows.set(id, { ...rows.get(id), ...row });
            return { error: null };
        });
        // Behave like the unique index on webhook_events.event_id
        const seen = new Set<string>();
        insertEvent.mockReset();
        insertEvent.mockImplementation(async ({ event_id }) => {
            if (seen.has(event_id)) return { error: { code: '23505' } };
            seen.add(event_id);
            return { error: null };
        });
    });

    async function deliver(transcript: string) {
        const payload = JSON.stringify({
            event: 'transcript_updated',
            call: { ...JSON.parse(body).call, call_status: 'ongoing', transcript },
        });
        const signature = await sign(payload, 'key_test');
        return handleWebhookEvent(parseRetellWebhook(payload, headers(signature)));
    }

    it('inserts a row when the call has none yet', async () => {
        await deliver('Agent: Hello');

        expect(rows.get('call_1')).toMatchObject({
            agent_id: 'agent-1', status: 'in_progress', transcript: 'Agent: Hello',
        });
        expect(broadcast).toHaveBeenCalledWith({ callId: 'call_1', transcript: 'Agent: Hello' });
    });

    it('processes every update of the same call', async () => {
        await deliver('Agent: Hello');
        await deliver('Agent: Hello\nUser: Hi');

        expect(rows.get('call_1')?.transcript).toBe('Agent: Hello\nUser: Hi');
        expect(broadcast).toHaveBeenCalledTimes(2);
    });

    it.each(['completed', 'failed'])('leaves a %s call unchanged but still broadcasts', async (status) => {
        rows.set('call_1', { external_id: 'call_1', status, transcript: 'Agent: Final' });

        await deliver('Agent: Final\nUser: Bye');

        expect(rows.get('call_1')).toEqual({ external_id: 'call_1', status, transcript: 'Agent: Final' });
        expect(broadcast).toHaveBeenCalledWith({ callId: 'call_1', transcript: 'Agent: Final\nUser: Bye' });
    });
});
