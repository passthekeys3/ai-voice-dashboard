import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';

let fake: ReturnType<typeof createFakeSupabase>;
let event: { id: string; type: string; account?: string; data: { object: Record<string, unknown> } };
let db: { seen: Result; insert: Result; agency: Result; update: Result; clients: Result };
const sendSlackMessage = vi.fn(async () => {});
const background: Promise<unknown>[] = [];

vi.hoisted(() => { process.env.STRIPE_CONNECT_WEBHOOK_SECRET = 'test-secret'; });
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }));
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/integrations/slack', () => ({
    sendSlackMessage: () => sendSlackMessage(),
    buildAlertPayload: () => ({}),
}));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({ webhooks: { constructEvent: () => event } }),
}));

import { POST } from './route';

const has = (ops: RecordedOp[], method: string) => ops.some((o) => o.method === method);

function respond(table: string, ops: RecordedOp[]) {
    if (table === 'webhook_events') return has(ops, 'insert') ? db.insert : db.seen;
    if (table === 'agencies') return has(ops, 'update') ? db.update : db.agency;
    if (table === 'clients') return db.clients;
    return {};
}

async function deliver() {
    const res = await POST(new NextRequest('http://localhost/api/webhooks/stripe-connect', { method: 'POST', body: '{}' }));
    await Promise.all(background);
    return { status: res.status, body: await res.json() };
}

const recorded = () => fake.on('webhook_events', 'insert').length;
const failed = { error: { code: '57014' } };
const accountUpdated = { id: 'evt_1', type: 'account.updated', data: { object: { id: 'acct_1' } } };
const deauthorized = { id: 'evt_2', type: 'account.application.deauthorized', account: 'acct_1', data: { object: {} } };
const invoiceFailed = { id: 'evt_3', type: 'invoice.payment_failed', account: 'acct_1', data: { object: { id: 'in_1' } } };

beforeEach(() => {
    fake = createFakeSupabase(respond);
    sendSlackMessage.mockClear();
    background.length = 0;
    event = accountUpdated;
    const agency = { id: 'ag1', integrations: { slack: { enabled: true, webhook_url: 'https://slack.test/hook' } } };
    db = { seen: {}, insert: {}, agency: { data: agency }, update: {}, clients: {} };
});

describe('POST /api/webhooks/stripe-connect', () => {
    it('records the event after handling it', async () => {
        expect((await deliver()).status).toBe(200);
        const writes = fake.queries.filter((q) => has(q.ops, 'update') || has(q.ops, 'insert'));
        expect(writes.map((q) => q.table)).toEqual(['agencies', 'webhook_events']);
    });

    it('returns duplicate for a recorded event', async () => {
        db.seen = { data: { event_id: 'evt_1' } };
        expect((await deliver()).body).toEqual({ received: true, duplicate: true });
        expect(fake.on('agencies')).toHaveLength(0);
    });

    it('ignores other event types', async () => {
        event = { id: 'evt_9', type: 'charge.succeeded', data: { object: {} } };
        expect((await deliver()).status).toBe(200);
        expect(fake.queries).toHaveLength(0);
    });

    it.each([
        ['account update', accountUpdated, () => { db.update = failed; }],
        ['client clearing', deauthorized, () => { db.clients = failed; }],
        ['deauthorize lookup', deauthorized, () => { db.agency = failed; }],
        ['invoice lookup', invoiceFailed, () => { db.agency = failed; }],
    ])('returns 500 and leaves the event unrecorded when the %s fails', async (_name, evt, breakIt) => {
        event = evt;
        breakIt();
        expect((await deliver()).status).toBe(500);
        expect(recorded()).toBe(0);
    });

    it('keeps the account ID when clearing clients fails, so a retry finds the agency', async () => {
        event = deauthorized;
        db.clients = failed;
        await deliver();
        expect(fake.on('agencies', 'update')).toHaveLength(0);
    });

    it('notifies Slack only when the event was newly recorded', async () => {
        event = invoiceFailed;
        db.insert = { error: { code: '23505' } };
        await deliver();
        expect(sendSlackMessage).not.toHaveBeenCalled();
        db.insert = {};
        await deliver();
        expect(sendSlackMessage).toHaveBeenCalledTimes(1);
    });
});
