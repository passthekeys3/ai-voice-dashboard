import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';
import { unsubscribeToken } from '@/lib/reports/unsubscribe';

const CLIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let recipients: string[];
let fake: ReturnType<typeof createFakeSupabase>;

function respond(table: string, ops: RecordedOp[]): Result | undefined {
    if (table === 'clients' && ops.some((o) => o.method === 'maybeSingle')) {
        return { data: { report_recipients: recipients } };
    }
    return undefined;
}

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));

import { POST } from './route';
import * as route from './route';

function post(query: Record<string, string>, body?: Record<string, string>) {
    const qs = new URLSearchParams(query).toString();
    return new NextRequest(`http://localhost/api/reports/unsubscribe?${qs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(body ?? { 'List-Unsubscribe': 'One-Click' }).toString(),
    });
}

function link(email: string) {
    return { c: CLIENT_ID, e: email, t: unsubscribeToken(CLIENT_ID, email) };
}

function updatedRecipients(): string[] | null {
    const q = fake.on('clients', 'update')[0];
    return q ? (q.ops.find((o) => o.method === 'update')!.args[0] as { report_recipients: string[] }).report_recipients : null;
}

beforeEach(() => {
    vi.stubEnv('ENCRYPTION_KEY', 'test-key-for-unsubscribe-tokens');
    recipients = ['bob@x.com', 'Alice@X.com', 'carol@x.com'];
    fake = createFakeSupabase(respond);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('POST /api/reports/unsubscribe', () => {
    it('has no GET handler, so link scanners cannot unsubscribe anyone', () => {
        expect((route as Record<string, unknown>).GET).toBeUndefined();
    });

    it('rejects a bad token', async () => {
        const res = await POST(post({ ...link('bob@x.com'), t: 'f'.repeat(64) }));
        expect(res.status).toBe(400);
        expect(fake.queries).toHaveLength(0);
    });

    it('rejects missing params and bad client ids', async () => {
        expect((await POST(post({}))).status).toBe(400);
        expect((await POST(post({ ...link('bob@x.com'), c: 'not-a-uuid' }))).status).toBe(400);
        expect(fake.queries).toHaveLength(0);
    });

    it('rejects a token issued for a different address', async () => {
        const res = await POST(post({ c: CLIENT_ID, e: 'carol@x.com', t: unsubscribeToken(CLIENT_ID, 'bob@x.com') }));
        expect(res.status).toBe(400);
    });

    it('removes the address (case-insensitively) and leaves the others', async () => {
        const res = await POST(post(link('ALICE@x.com')));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
        expect(updatedRecipients()).toEqual(['bob@x.com', 'carol@x.com']);
    });

    it('is idempotent when the address is already gone', async () => {
        const res = await POST(post(link('nobody@x.com')));
        expect(res.status).toBe(200);
        expect(fake.on('clients', 'update')).toHaveLength(0);
    });

    it('also accepts the parameters in the form body', async () => {
        const l = link('bob@x.com');
        const req = new NextRequest('http://localhost/api/reports/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ ...l, 'List-Unsubscribe': 'One-Click' }).toString(),
        });
        expect((await POST(req)).status).toBe(200);
        expect(updatedRecipients()).toEqual(['Alice@X.com', 'carol@x.com']);
    });

    it('redirects the confirmation page form with a 303', async () => {
        const res = await POST(post(link('bob@x.com'), { source: 'page' }));
        expect(res.status).toBe(303);
        expect(new URL(res.headers.get('location')!).pathname + new URL(res.headers.get('location')!).search).toBe('/report-unsubscribe?done=1');
        expect(updatedRecipients()).toEqual(['Alice@X.com', 'carol@x.com']);
    });
});
