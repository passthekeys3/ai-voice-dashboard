import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';

let fake: ReturnType<typeof createFakeSupabase>;
let event: { id: string; type: string; data: { object: Record<string, unknown> } };
let db: { seen: Result; insert: Result; agency: Result; update: Result };
const sendEmail = vi.fn(async () => ({}));
const background: Promise<unknown>[] = [];

vi.hoisted(() => { process.env.STRIPE_WEBHOOK_SECRET = 'test-secret'; });
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }));
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/email/send', () => ({ sendEmail: () => sendEmail() }));
vi.mock('@/lib/stripe', () => ({
    getStripe: () => ({ webhooks: { constructEvent: () => event } }),
}));

import { POST } from './route';

const has = (ops: RecordedOp[], method: string) => ops.some((o) => o.method === method);

function respond(table: string, ops: RecordedOp[]) {
    if (table === 'webhook_events') return has(ops, 'insert') ? db.insert : db.seen;
    if (table === 'agencies') return has(ops, 'update') ? db.update : db.agency;
    if (table === 'profiles') return { data: { email: 'owner@example.test', full_name: 'Owner' } };
    return {};
}

const subscription = {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    cancel_at_period_end: false,
    metadata: {},
    items: { data: [{ price: { id: 'price_1' } }] },
};

async function deliver() {
    const res = await POST(new NextRequest('http://localhost/api/webhooks/stripe', { method: 'POST', body: '{}' }));
    await Promise.all(background);
    return { status: res.status, body: await res.json() };
}

const recorded = () => fake.on('webhook_events', 'insert').length;

beforeEach(() => {
    fake = createFakeSupabase(respond);
    sendEmail.mockClear();
    background.length = 0;
    event = { id: 'evt_1', type: 'customer.subscription.updated', data: { object: subscription } };
    db = { seen: {}, insert: {}, agency: { data: { id: 'ag1' } }, update: {} };
});

describe('POST /api/webhooks/stripe', () => {
    it('records the event only after the agency is updated', async () => {
        expect((await deliver()).status).toBe(200);
        const order = fake.queries
            .filter((q) => has(q.ops, 'update') || has(q.ops, 'insert'))
            .map((q) => q.table);
        expect(order).toEqual(['agencies', 'webhook_events']);
    });

    it('returns duplicate without doing anything for a recorded event', async () => {
        db.seen = { data: { event_id: 'evt_1' } };
        expect((await deliver()).body).toEqual({ received: true, duplicate: true });
        expect(fake.on('agencies')).toHaveLength(0);
    });

    it.each([
        ['the duplicate check', () => { db.seen = { error: { code: '57014' } }; }],
        ['the agency lookup', () => { db.agency = { error: { code: '57014' } }; }],
        ['the agency update', () => { db.update = { error: { code: '57014' } }; }],
    ])('returns 500 and leaves the event unrecorded when %s fails', async (_name, breakIt) => {
        breakIt();
        expect((await deliver()).status).toBe(500);
        expect(recorded()).toBe(0);
    });

    it('returns 500 when the event cannot be recorded', async () => {
        db.insert = { error: { code: '57014' } };
        expect((await deliver()).status).toBe(500);
    });

    it('returns 200 and records the event when no agency matches', async () => {
        db.agency = {};
        expect((await deliver()).status).toBe(200);
        expect(recorded()).toBe(1);
    });

    it('emails once, only after the event is recorded', async () => {
        event = { id: 'evt_2', type: 'invoice.paid', data: { object: { id: 'in_1', customer: 'cus_1', amount_paid: 500 } } };
        await deliver();
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it.each(['23505', '57014'])('sends no email when recording fails with %s', async (code) => {
        event = { id: 'evt_2', type: 'invoice.payment_failed', data: { object: { id: 'in_1', customer: 'cus_1', amount_due: 500 } } };
        db.insert = { error: { code } };
        expect((await deliver()).status).toBe(code === '23505' ? 200 : 500);
        expect(sendEmail).not.toHaveBeenCalled();
    });
});
