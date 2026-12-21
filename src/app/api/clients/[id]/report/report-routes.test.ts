import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

// ── Fakes ────────────────────────────────────────────────────────────────────

let tierError: string | null = null;
let clientRow: Record<string, unknown> | null;
let admins: { email: string }[];
let lastSend: unknown;
let updates: Record<string, unknown>[];
let rateAllowed: boolean;
const sent: Record<string, unknown>[] = [];

function chain(table: string) {
    const ops: string[] = [];
    const c: Record<string, unknown> = {};
    let updateArg: Record<string, unknown> | null = null;
    for (const m of ['select', 'eq', 'order', 'limit', 'single', 'maybeSingle']) c[m] = () => { ops.push(m); return c; };
    c.update = (arg: Record<string, unknown>) => { updateArg = arg; return c; };
    c.then = (f: (v: unknown) => unknown) => {
        let result: { data: unknown; error: unknown } = { data: null, error: null };
        if (updateArg) updates.push(updateArg);
        else if (table === 'clients') result = clientRow ? { data: clientRow, error: null } : { data: null, error: { code: 'PGRST116' } };
        else if (table === 'profiles') result = { data: admins, error: null };
        else if (table === 'client_report_sends') result = { data: lastSend, error: null };
        return Promise.resolve(result).then(f);
    };
    return c;
}

vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({ from: (t: string) => chain(t) }),
    createServiceClient: () => ({ from: (t: string) => chain(t) }),
}));

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({
        id: 'u1',
        email: 'me@acme.io',
        profile: { role: 'agency_admin' },
        agency: { id: AGENCY_ID, name: 'Acme', subscription_price_id: 'p', subscription_status: 'active' },
    }),
    isAgencyAdmin: () => true,
}));

vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => tierError }));

vi.mock('@/lib/rate-limit', () => ({
    checkRateLimitAsync: async () => ({ allowed: rateAllowed, remaining: 0, resetTime: Date.now() + 1000, source: 'memory' }),
}));

vi.mock('@/lib/email/send', () => ({
    sendEmail: async (opts: Record<string, unknown>) => { sent.push(opts); return true; },
}));

vi.mock('@/lib/reports/build', () => ({
    loadClientReportData: async () => ({
        period: { label: 'November 2026', prevMonthName: 'October' },
        identity: { fromName: 'Acme', color: '#000000', portalUrl: 'https://portal.acme.io' },
        stats: {}, kpis: [],
    }),
    renderClientReport: ({ test }: { test?: boolean }) => ({
        email: { subject: `${test ? '[Test] ' : ''}Report`, html: '<p>report</p>', text: 'report' },
    }),
}));

import { GET, PATCH } from './route';
import { GET as PREVIEW } from './preview/route';
import { POST as TEST } from './test/route';

const ctx = { params: Promise.resolve({ id: CLIENT_ID }) };
const url = `http://localhost/api/clients/${CLIENT_ID}/report`;

function patch(body: unknown) {
    return new NextRequest(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

beforeEach(() => {
    tierError = null;
    rateAllowed = true;
    updates = [];
    sent.length = 0;
    admins = [{ email: 'Owner@Bright.com' }];
    lastSend = { period_start: '2026-11-01', status: 'sent', sent_count: 2, created_at: '2026-12-01T15:00:00Z' };
    clientRow = { id: CLIENT_ID, name: 'Bright', email: 'front@bright.com', report_enabled: false, report_recipients: ['front@bright.com'] };
});

describe('GET /api/clients/[id]/report', () => {
    it('returns settings, suggestions not already added, and the last send', async () => {
        const res = await GET(new NextRequest(url), ctx);
        expect(res.status).toBe(200);
        const { data } = await res.json();
        expect(data.enabled).toBe(false);
        expect(data.recipients).toEqual(['front@bright.com']);
        expect(data.suggestions).toEqual(['owner@bright.com']);
        expect(data.lastSend).toMatchObject({ status: 'sent', sent_count: 2 });
    });

    it('404s for a client outside the agency', async () => {
        clientRow = null;
        expect((await GET(new NextRequest(url), ctx)).status).toBe(404);
    });

    it('400s on a malformed id', async () => {
        expect((await GET(new NextRequest(url), { params: Promise.resolve({ id: 'nope' }) })).status).toBe(400);
    });
});

describe('PATCH /api/clients/[id]/report', () => {
    it('rejects invalid emails and lists them', async () => {
        const res = await PATCH(patch({ recipients: 'good@x.com, bad-address' }), ctx);
        expect(res.status).toBe(400);
        expect((await res.json()).error.message).toContain('bad-address');
        expect(updates).toHaveLength(0);
    });

    it('rejects more than 10 recipients', async () => {
        const many = Array.from({ length: 11 }, (_, i) => `u${i}@x.com`);
        const res = await PATCH(patch({ recipients: many }), ctx);
        expect(res.status).toBe(400);
        expect((await res.json()).error.message).toContain('10');
    });

    it('rejects enabling with no recipients', async () => {
        clientRow!.report_recipients = [];
        const res = await PATCH(patch({ enabled: true }), ctx);
        expect(res.status).toBe(400);
        expect(updates).toHaveLength(0);
    });

    it('404s for another agency\'s client', async () => {
        clientRow = null;
        expect((await PATCH(patch({ enabled: false }), ctx)).status).toBe(404);
        expect(updates).toHaveLength(0);
    });

    it('blocks enabling when the plan lacks white label', async () => {
        tierError = 'Upgrade to use white-label features';
        const res = await PATCH(patch({ enabled: true }), ctx);
        expect(res.status).toBe(403);
        expect((await res.json()).error.message).toBe('Upgrade to use white-label features');
        expect(updates).toHaveLength(0);
    });

    it('saves normalised recipients and the enabled flag', async () => {
        const res = await PATCH(patch({ enabled: true, recipients: 'A@x.com\nb@x.com, a@X.com' }), ctx);
        expect(res.status).toBe(200);
        expect(updates[0]).toEqual({ report_enabled: true, report_recipients: ['a@x.com', 'b@x.com'] });
        expect((await res.json()).data).toEqual({ enabled: true, recipients: ['a@x.com', 'b@x.com'] });
    });

    it('lets agencies switch off even if their plan lapsed', async () => {
        tierError = 'Your subscription is not active.';
        clientRow!.report_enabled = true;
        const res = await PATCH(patch({ enabled: false }), ctx);
        expect(res.status).toBe(200);
        expect(updates[0]).toMatchObject({ report_enabled: false });
    });
});

describe('preview and test routes', () => {
    it('serves the preview as uncached HTML', async () => {
        const res = await PREVIEW(new NextRequest(`${url}/preview`), ctx);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.text()).toBe('<p>report</p>');
    });

    it('sends the test only to the signed-in user', async () => {
        vi.stubEnv('ENCRYPTION_KEY', 'k');
        const res = await TEST(new NextRequest(`${url}/test`, { method: 'POST' }), ctx);
        expect(res.status).toBe(200);
        expect((await res.json()).data).toEqual({ sentTo: 'me@acme.io' });
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ to: 'me@acme.io', subject: '[Test] Report' });
        vi.unstubAllEnvs();
    });

    it('rate limits test sends and enforces the tier', async () => {
        vi.stubEnv('ENCRYPTION_KEY', 'k');
        rateAllowed = false;
        expect((await TEST(new NextRequest(`${url}/test`, { method: 'POST' }), ctx)).status).toBe(429);
        rateAllowed = true;
        tierError = 'Upgrade';
        expect((await TEST(new NextRequest(`${url}/test`, { method: 'POST' }), ctx)).status).toBe(403);
        expect(sent).toHaveLength(0);
        vi.unstubAllEnvs();
    });
});
