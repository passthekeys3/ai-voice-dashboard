import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

process.env.ENCRYPTION_KEY = 'a'.repeat(64);
process.env.NEXT_PUBLIC_APP_URL = 'https://buildvoiceai.com';

const ID = '11111111-1111-4111-8111-111111111111';
type Meta = Record<string, unknown>;
let login: { id: string; email: string; app_metadata: Meta } | null;
let profile: Record<string, unknown>;
let others: string[];
let signedIn: boolean;
let agency: Record<string, unknown>;
let failProfileUpdate: boolean;
let updateError: { code: string } | null;
let limited: boolean;
let sendOk: (to: string) => boolean;
const mails: { to: string; subject: string; html: string; text: string; fromName?: string }[] = [];
const signIns: unknown[] = [];

// Behaves like Supabase: app_metadata is merged, and null removes a key
const updateUserById = vi.fn(async (_id: string, attrs: { email?: string; app_metadata?: Meta }) => {
    if (attrs.email && updateError) return { error: updateError };
    if (attrs.email) login!.email = attrs.email;
    for (const [k, v] of Object.entries(attrs.app_metadata ?? {})) {
        if (v === null) delete login!.app_metadata[k];
        else login!.app_metadata[k] = v;
    }
    return { error: null };
});
const admin = {
    auth: { admin: { updateUserById, getUserById: async (id: string) => ({ data: { user: login && id === login.id ? { ...login } : null } }) } },
    from: () => ({
        select: (cols: string) => cols === 'id'
            ? { ilike: (_c: string, v: string) => ({ neq: () => ({ limit: async () => ({ data: others.filter((o) => o === v.replace(/\\/g, '')).map((id) => ({ id })) }) }) }) }
            : { eq: () => ({ maybeSingle: async () => ({ data: profile }) }) },
        update: (values: Meta) => ({
            eq: async () => {
                if (failProfileUpdate) return { error: { code: 'XX000' } };
                Object.assign(profile, values);
                return { error: null };
            },
        }),
    }),
};
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => admin,
    createAuthClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn && login ? { ...login } : null } }) } }),
}));
const account = () => ({ id: ID, email: login!.email, profile, agency });
vi.mock('@/lib/assistants/account', () => ({ getOwnAccount: async () => account() }));
vi.mock('@/lib/auth', () => ({
    withAgency: async () => account(),
    isClientUser: (u: { profile: { role: string } }) => u.profile.role.startsWith('client_'),
}));
vi.mock('@/lib/shared-rate-limit', () => ({ checkSharedRateLimit: async () => ({ allowed: !limited }) }));
vi.mock('@/lib/email/send', () => ({
    sendEmail: async (m: (typeof mails)[number]) => { mails.push(m); return sendOk(m.to); },
}));
vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            signInWithPassword: async (c: { password: string }) => {
                signIns.push(c);
                return { error: c.password === 'right' ? null : { code: c.password === 'down' ? 'unexpected_failure' : 'invalid_credentials' } };
            },
            signOut: async () => ({ error: null }),
        },
    }),
}));

beforeEach(() => {
    login = { id: ID, email: 'old@acme.test', app_metadata: { provider: 'email' } };
    profile = { id: ID, email: 'old@acme.test', role: 'agency_admin' };
    agency = { name: 'Acme', branding: { support_email: 'help@acme.test' }, custom_domain: 'portal.acme.test', domain_verified: true };
    others = [];
    signedIn = true;
    failProfileUpdate = limited = false;
    updateError = null;
    sendOk = () => true;
    mails.length = signIns.length = 0;
    updateUserById.mockClear();
});

const post = (path: string, body: unknown) => new NextRequest(`https://evil.test${path}`, { method: 'POST', body: JSON.stringify(body) });
async function ask(email: unknown = 'new@acme.test', password: unknown = 'right') {
    const { POST } = await import('./route');
    const res = await POST(post('/api/auth/change-email', { email, password }));
    return { status: res.status, body: await res.json() };
}
async function use(link: object) {
    const { POST } = await import('./confirm/route');
    const res = await POST(post('/api/auth/change-email/confirm', link));
    return { status: res.status, body: await res.json() };
}
const linkIn = (to: string, n = 0) => {
    const url = new URL(mails.filter((m) => m.to === to)[n].text.match(/https:\S+/)![0]);
    return { url, params: Object.fromEntries(url.searchParams) };
};

describe('changing a login email', () => {
    it('changes nothing until the new address confirms, then moves the login and profile', async () => {
        expect(await ask(' New@Acme.test ')).toEqual({ status: 200, body: { pending: 'new@acme.test' } });
        expect(login!.email).toBe('old@acme.test');
        expect(mails.map((m) => m.to)).toEqual(['old@acme.test', 'new@acme.test']);
        // Our own host, never the host the request came in on
        expect(linkIn('new@acme.test').url.origin).toBe('https://buildvoiceai.com');

        signedIn = false; // the link works on another device
        expect(await use(linkIn('new@acme.test').params)).toEqual({ status: 200, body: { status: 'changed', email: 'new@acme.test' } });
        expect(login!.email).toBe('new@acme.test');
        expect(profile.email).toBe('new@acme.test');
        expect(login!.app_metadata).toEqual({ provider: 'email' });
        expect(mails[2]).toMatchObject({ to: 'old@acme.test', subject: 'Your BuildVoiceAI login email was changed' });

        // Used once
        expect((await use(linkIn('new@acme.test').params)).status).toBe(400);
    });

    it('never shows the old address the full new one', async () => {
        await ask();
        await use(linkIn('new@acme.test').params);
        const toOld = mails.filter((m) => m.to === 'old@acme.test');
        expect(toOld).toHaveLength(2);
        for (const m of toOld) {
            expect(m.html + m.text).not.toContain('new@acme.test');
            expect(m.text).toContain('n***@acme.test');
        }
    });

    it('lets the old address stop it, which kills the confirm link', async () => {
        await ask();
        expect((await use(linkIn('old@acme.test').params)).body).toEqual({ status: 'cancelled' });
        expect((await use(linkIn('new@acme.test').params)).status).toBe(400);
        expect(login!.email).toBe('old@acme.test');
    });

    it('can be cancelled from settings, and a newer request replaces an older one', async () => {
        await ask('first@acme.test');
        await ask('second@acme.test');
        expect((await use(linkIn('first@acme.test').params)).status).toBe(400);
        const { DELETE } = await import('./route');
        expect((await DELETE()).status).toBe(200);
        expect((await use(linkIn('second@acme.test').params)).status).toBe(400);
        expect(login!.email).toBe('old@acme.test');
    });

    it('refuses forged, swapped and expired links', async () => {
        await ask();
        const good = linkIn('new@acme.test').params;
        const cancel = linkIn('old@acme.test').params;
        // The old address holds a cancel link: it must not work as a confirm link
        expect((await use({ ...cancel, a: 'confirm' })).status).toBe(400);
        expect((await use({ ...good, t: 'f'.repeat(64) })).status).toBe(400);
        expect((await use({ ...good, u: ID.replace(/1/g, '2') })).status).toBe(400);
        expect((await use({})).status).toBe(400);
        (login!.app_metadata.pending_email as { exp: number }).exp = Date.now() - 1;
        expect((await use(good)).status).toBe(400);
        expect(login!.email).toBe('old@acme.test');
    });

    it('needs the right password and a sign-in', async () => {
        expect(await ask('new@acme.test', 'wrong')).toEqual({ status: 400, body: { error: 'That password is not right.' } });
        expect((await ask('new@acme.test', 'down')).status).toBe(502);
        expect((await ask('new@acme.test', '')).status).toBe(400);
        limited = true;
        expect((await ask()).status).toBe(429);
        limited = false;
        signedIn = false;
        expect((await ask()).status).toBe(401);
        expect(mails).toEqual([]);
        expect(updateUserById).not.toHaveBeenCalled();
    });

    it('refuses bad, unchanged and taken addresses', async () => {
        for (const bad of ['', 'nope', 'a@b', 'x@y.test\r\nBcc: z@z.test', 5]) expect((await ask(bad)).status).toBe(400);
        expect((await ask('OLD@acme.test')).status).toBe(400);
        expect(signIns).toEqual([]);
        others = ['new@acme.test'];
        expect((await ask()).status).toBe(409);
        expect(mails).toEqual([]);
    });

    it('handles the address being taken while the link was waiting', async () => {
        await ask();
        others = ['new@acme.test'];
        updateError = { code: 'unexpected_failure' };
        expect((await use(linkIn('new@acme.test').params)).status).toBe(409);
        expect(login!.email).toBe('old@acme.test');
    });

    it('puts the login back if the profile cannot be updated', async () => {
        await ask();
        failProfileUpdate = true;
        expect((await use(linkIn('new@acme.test').params)).status).toBe(500);
        expect(login!.email).toBe('old@acme.test');
        expect(profile.email).toBe('old@acme.test');
    });

    it('drops the request if either email cannot be sent', async () => {
        for (const broken of ['old@acme.test', 'new@acme.test']) {
            sendOk = (to) => to !== broken;
            expect((await ask()).status).toBe(502);
            expect(login!.app_metadata).toEqual({ provider: 'email' });
        }
    });

    it('sends clients their agency\'s brand and domain, never ours', async () => {
        profile.role = 'client_admin';
        await ask();
        expect(linkIn('new@acme.test').url.origin).toBe('https://portal.acme.test');
        await use(linkIn('new@acme.test').params);
        expect(mails).toHaveLength(3);
        for (const m of mails) {
            expect(m.fromName).toBe('Acme');
            expect(m.subject + m.html + m.text).not.toMatch(/buildvoiceai/i);
        }
    });
});
