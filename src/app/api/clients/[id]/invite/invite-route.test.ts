import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CLIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

let tables: Record<string, { data?: unknown; error?: unknown }[]> = {};
let generateLinkResult: { data: unknown; error: unknown } = { data: null, error: null };
const sent: Record<string, unknown>[] = [];
let sendResult = true;

function chain(table: string) {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'insert', 'eq', 'single', 'maybeSingle']) c[m] = () => c;
    c.then = (f: (v: unknown) => unknown) => {
        const next = tables[table]?.shift() ?? { data: null, error: null };
        return Promise.resolve({ data: next.data ?? null, error: next.error ?? null }).then(f);
    };
    return c;
}

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        from: (t: string) => chain(t),
        auth: {
            admin: {
                createUser: async () => ({ data: { user: { id: 'new-user' } }, error: null }),
                generateLink: async () => generateLinkResult,
                getUserById: async () => ({ data: { user: null } }),
                deleteUser: async () => ({}),
            },
        },
    }),
}));

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({
        id: 'u1',
        profile: { role: 'agency_admin' },
        agency: {
            id: AGENCY_ID,
            name: 'Acme',
            branding: { company_name: 'Acme Voice', support_email: 'help@acme.io' },
            custom_domain: 'portal.acme.io',
            domain_verified: true,
        },
    }),
    isAgencyAdmin: () => true,
}));

vi.mock('@/lib/email/send', () => ({
    sendEmail: async (opts: Record<string, unknown>) => {
        sent.push(opts);
        return sendResult;
    },
}));

function req(body: unknown) {
    return new NextRequest(`http://localhost/api/clients/${CLIENT_ID}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}
const ctx = { params: Promise.resolve({ id: CLIENT_ID }) };

beforeEach(() => {
    sent.length = 0;
    sendResult = true;
    tables = {
        clients: [{ data: { id: CLIENT_ID, name: 'Bright Dental', agency_id: AGENCY_ID } }],
        profiles: [{ data: null }, { data: { id: 'new-user', email: 'ana@bright.com' } }],
    };
    generateLinkResult = { data: { properties: { hashed_token: 'tok123', action_link: 'https://x' } }, error: null };
});

describe('POST /api/clients/[id]/invite', () => {
    it('emails a white-labeled invite that links to the agency domain', async () => {
        const { POST } = await import('./route');
        const res = await POST(req({ email: 'ana@bright.com', full_name: 'Ana' }), ctx);
        const json = await res.json();
        expect(res.status).toBe(200);
        expect(json.data?.warning ?? json.warning).toBeUndefined();
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ to: 'ana@bright.com', fromName: 'Acme Voice', replyTo: 'help@acme.io' });
        expect(String(sent[0].html)).toContain('https://portal.acme.io/confirm?token_hash=tok123&amp;type=invite&amp;next=%2Freset-password');
        expect(String(sent[0].html)).not.toMatch(/BuildVoiceAI/i);
    });

    it('warns when the email could not be sent', async () => {
        sendResult = false;
        const { POST } = await import('./route');
        const res = await POST(req({ email: 'ana@bright.com', full_name: 'Ana' }), ctx);
        const json = await res.json();
        expect(JSON.stringify(json)).toContain('invite_email_failed');
    });

    it('warns and sends nothing when no invite token comes back', async () => {
        generateLinkResult = { data: null, error: { status: 500 } };
        const { POST } = await import('./route');
        const res = await POST(req({ email: 'ana@bright.com', full_name: 'Ana' }), ctx);
        expect(JSON.stringify(await res.json())).toContain('invite_email_failed');
        expect(sent).toHaveLength(0);
    });
});
