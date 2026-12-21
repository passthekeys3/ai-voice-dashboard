import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase, type RecordedOp, type Result } from '@/lib/dnc/testing/fake-supabase';

const CLIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// ── Fakes ────────────────────────────────────────────────────────────────────

interface World {
    clients: unknown[];
    existingSend: unknown;
    claimError: unknown;
    totalCalls: number;
    sendResults: boolean[];
}
let world: World;
let fake: ReturnType<typeof createFakeSupabase>;
const sent: Record<string, unknown>[] = [];

function respond(table: string, ops: RecordedOp[]): Result | undefined {
    const has = (m: string) => ops.some((o) => o.method === m);
    if (table === 'clients') return { data: world.clients };
    if (table === 'client_report_sends') {
        if (has('insert')) return { error: world.claimError };
        if (has('maybeSingle')) return { data: world.existingSend };
    }
    return undefined;
}

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));

const sleeps: number[] = [];
vi.mock('@/lib/reports/throttle', () => ({
    SEND_SPACING_MS: 600,
    sleep: async (ms: number) => { sleeps.push(ms); },
}));

vi.mock('@/lib/billing/tiers', () => ({
    checkFeatureAccess: (price: string | null) => (price === 'price_bad' ? 'Upgrade to use white label' : null),
}));

vi.mock('@/lib/email/send', () => ({
    sendEmail: async (opts: Record<string, unknown>) => {
        sent.push(opts);
        return world.sendResults.shift() ?? true;
    },
}));

vi.mock('@/lib/reports/build', async () => {
    const actual = await vi.importActual<typeof import('@/lib/reports/build')>('@/lib/reports/build');
    const { computeReportStats } = await import('@/lib/reports/stats');
    const { previousMonthPeriod } = await import('@/lib/reports/period');
    return {
        ...actual,
        loadClientReportData: async () => ({
            period: previousMonthPeriod(new Date()),
            identity: { fromName: 'Acme Voice', replyTo: 'help@acme.io', color: '#112233', portalUrl: 'https://portal.acme.io' },
            stats: computeReportStats(
                Array.from({ length: world.totalCalls }, () => ({
                    started_at: '2026-11-03T10:00:00Z', status: 'completed', direction: 'inbound', sentiment: null, duration_seconds: 60,
                })),
                [],
            ),
            kpis: [],
        }),
    };
});

import { GET, POST } from './route';

function clientRow(over: Record<string, unknown> = {}, agencyOver: Record<string, unknown> = {}) {
    return {
        id: CLIENT_ID,
        name: 'Bright Dental',
        agency_id: AGENCY_ID,
        report_recipients: ['a@x.com', 'b@x.com'],
        agencies: { id: AGENCY_ID, name: 'Acme', subscription_price_id: 'price_ok', subscription_status: 'active', ...agencyOver },
        ...over,
    };
}

function req(secret: string | null = 'cron-secret', method = 'POST') {
    return new NextRequest('http://localhost/api/cron/client-reports', {
        method,
        headers: secret ? { authorization: `Bearer ${secret}` } : {},
    });
}

beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 'cron-secret');
    vi.stubEnv('ENCRYPTION_KEY', 'test-key-for-unsubscribe-tokens');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T15:00:00Z'));
    sent.length = 0;
    sleeps.length = 0;
    world = { clients: [clientRow()], existingSend: null, claimError: null, totalCalls: 5, sendResults: [] };
    fake = createFakeSupabase(respond);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
});

describe('POST /api/cron/client-reports', () => {
    it('rejects requests without the cron secret', async () => {
        expect((await POST(req(null))).status).toBe(401);
        expect((await POST(req('wrong-secret'))).status).toBe(401);
        expect(fake.queries).toHaveLength(0);
    });

    it('also answers GET (what Vercel Cron sends)', async () => {
        expect(GET).toBeTypeOf('function');
        const res = await GET(req('cron-secret', 'GET'));
        expect(res.status).toBe(200);
    });

    it('does nothing outside the send window', async () => {
        vi.setSystemTime(new Date('2026-12-06T15:00:00Z'));
        const res = await POST(req());
        expect(await res.json()).toEqual({ skipped: 'outside window' });
        expect(fake.queries).toHaveLength(0);
        expect(sent).toHaveLength(0);
    });

    it('skips agencies whose plan does not include white label', async () => {
        world.clients = [clientRow({}, { subscription_price_id: 'price_bad' })];
        const body = await (await POST(req())).json();
        expect(body.skippedTier).toBe(1);
        expect(body.sent).toBe(0);
        expect(sent).toHaveLength(0);
        expect(fake.on('client_report_sends')).toHaveLength(0);
    });

    it('skips clients with no recipients', async () => {
        world.clients = [clientRow({ report_recipients: [] })];
        const body = await (await POST(req())).json();
        expect(body.sent).toBe(0);
        expect(fake.on('client_report_sends')).toHaveLength(0);
    });

    it('skips a month that already has a send row', async () => {
        world.existingSend = { id: 'send-1', status: 'sent', updated_at: '2026-12-01T15:00:00Z' };
        const body = await (await POST(req())).json();
        expect(body.alreadyDone).toBe(1);
        expect(fake.on('client_report_sends', 'insert')).toHaveLength(0);
        expect(sent).toHaveLength(0);
    });

    it('takes over a stale sending claim and sends the report', async () => {
        world.existingSend = { id: 'old-claim', status: 'sending', updated_at: '2026-12-02T14:00:00Z' }; // 60 min old
        const body = await (await POST(req())).json();
        expect(body).toMatchObject({ sent: 1, alreadyDone: 0 });
        const del = fake.on('client_report_sends', 'delete')[0];
        expect(del.ops.filter((o) => o.method === 'eq').map((o) => o.args)).toEqual([['id', 'old-claim'], ['status', 'sending']]);
        const lt = del.ops.find((o) => o.method === 'lt')!;
        expect(lt.args).toEqual(['updated_at', '2026-12-02T14:30:00.000Z']);
        expect(fake.on('client_report_sends', 'insert')).toHaveLength(1);
        expect(sent).toHaveLength(2);
    });

    it('skips a fresh sending claim', async () => {
        world.existingSend = { id: 'live', status: 'sending', updated_at: '2026-12-02T14:45:00Z' }; // 15 min old
        const body = await (await POST(req())).json();
        expect(body.alreadyDone).toBe(1);
        expect(fake.on('client_report_sends', 'delete')).toHaveLength(0);
        expect(fake.on('client_report_sends', 'insert')).toHaveLength(0);
        expect(sent).toHaveLength(0);
    });

    it('never takes over sent or skipped rows, however old', async () => {
        for (const status of ['sent', 'skipped_no_calls']) {
            world.existingSend = { id: 'x', status, updated_at: '2026-11-01T00:00:00Z' };
            expect((await (await POST(req())).json()).alreadyDone).toBe(1);
        }
        expect(fake.on('client_report_sends', 'delete')).toHaveLength(0);
    });

    it('waits 600 ms between sends across the run, but not before the first', async () => {
        world.clients = [clientRow(), clientRow({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' })];
        await POST(req());
        expect(sent).toHaveLength(4);
        expect(sleeps).toEqual([600, 600, 600]);
    });

    it('skips when another run wins the claim (unique violation)', async () => {
        world.claimError = { code: '23505' };
        const body = await (await POST(req())).json();
        expect(body.alreadyDone).toBe(1);
        expect(body.failed).toBe(0);
        expect(sent).toHaveLength(0);
    });

    it('records skipped_no_calls and sends nothing when the month had no calls', async () => {
        world.totalCalls = 0;
        const body = await (await POST(req())).json();
        expect(body.skippedNoCalls).toBe(1);
        expect(sent).toHaveLength(0);
        const update = fake.on('client_report_sends', 'update')[0];
        expect(update.ops.find((o) => o.method === 'update')!.args[0]).toMatchObject({ status: 'skipped_no_calls' });
    });

    it('claims the month for the previous period, then sends one email per recipient with unsubscribe headers', async () => {
        const body = await (await POST(req())).json();
        expect(body).toMatchObject({ sent: 1, failed: 0, deferred: 0 });

        const claim = fake.on('client_report_sends', 'insert')[0].ops.find((o) => o.method === 'insert')!.args[0];
        expect(claim).toMatchObject({ client_id: CLIENT_ID, agency_id: AGENCY_ID, period_start: '2026-11-01', status: 'sending' });

        expect(sent).toHaveLength(2);
        expect(sent.map((s) => s.to)).toEqual(['a@x.com', 'b@x.com']); // never together on one email
        for (const s of sent) {
            expect(s.fromName).toBe('Acme Voice');
            expect(s.replyTo).toBe('help@acme.io');
            const headers = s.headers as Record<string, string>;
            expect(headers['List-Unsubscribe']).toMatch(/^<https:\/\/portal\.acme\.io\/api\/reports\/unsubscribe\?c=.+&e=.+&t=[0-9a-f]{64}>$/);
            expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
            expect(s.html as string).toContain('report-unsubscribe?c=');
        }
        // each recipient gets their own link
        expect((sent[0].headers as Record<string, string>)['List-Unsubscribe']).toContain('e=a%40x.com');
        expect((sent[1].headers as Record<string, string>)['List-Unsubscribe']).toContain('e=b%40x.com');

        const done = fake.on('client_report_sends', 'update')[0].ops.find((o) => o.method === 'update')!.args[0];
        expect(done).toMatchObject({ status: 'sent', recipient_count: 2, sent_count: 2 });
    });

    it('marks the month sent when at least one recipient succeeds', async () => {
        world.sendResults = [false, true];
        const body = await (await POST(req())).json();
        expect(body.sent).toBe(1);
        const done = fake.on('client_report_sends', 'update')[0].ops.find((o) => o.method === 'update')!.args[0];
        expect(done).toMatchObject({ status: 'sent', recipient_count: 2, sent_count: 1 });
        expect(fake.on('client_report_sends', 'delete')).toHaveLength(0);
    });

    it('deletes the claim when every send fails, so the next run retries', async () => {
        world.sendResults = [false, false];
        const body = await (await POST(req())).json();
        expect(body).toMatchObject({ sent: 0, failed: 1 });
        expect(fake.on('client_report_sends', 'delete')).toHaveLength(1);
        expect(fake.on('client_report_sends', 'update')).toHaveLength(0);
    });

    it('does not send without an unsubscribe link (missing ENCRYPTION_KEY) and releases the claim', async () => {
        vi.stubEnv('ENCRYPTION_KEY', '');
        const body = await (await POST(req())).json();
        expect(sent).toHaveLength(0);
        expect(body.failed).toBe(1);
        expect(fake.on('client_report_sends', 'delete')).toHaveLength(1);
    });

    it('keeps going when one client fails', async () => {
        world.clients = [clientRow({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' }), clientRow()];
        world.sendResults = [false, false, true, true];
        const body = await (await POST(req())).json();
        expect(body).toMatchObject({ sent: 1, failed: 1 });
    });

    it('defers remaining clients once the time budget is spent', async () => {
        world.clients = [clientRow(), clientRow({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' })];
        // The clock jumps past the budget while the first client is being processed
        let jumped = false;
        const from = fake.client.from.bind(fake.client);
        fake.client.from = ((t: string) => {
            if (t === 'client_report_sends' && !jumped) {
                jumped = true;
                vi.setSystemTime(new Date('2026-12-02T15:00:50Z'));
            }
            return from(t);
        }) as typeof fake.client.from;
        const body = await (await POST(req())).json();
        expect(body.sent).toBe(1);
        expect(body.deferred).toBe(1);
    });
});
