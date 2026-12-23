import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { Agency, Profile } from '@/types';

const agency = {
    name: 'Acme', branding: { company_name: 'Acme Voice', support_email: 'help@acme.io' },
    custom_domain: 'portal.acme.io', domain_verified: true,
} as unknown as Agency;
let profile: Partial<Profile> | null;
let authEmail: string;
let background: Promise<unknown>[] = [];
const generateLink = vi.fn();
const sendEmail = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: vi.fn(),
    createServiceClient: () => ({
        auth: { admin: { generateLink, getUserById: async () => ({ data: { user: { id: 'u1', email: authEmail } } }) } },
        from: (table: string) => {
            const query = {
                select: () => query, ilike: () => query, eq: () => query, limit: () => query,
                maybeSingle: async () => ({ data: profile, error: null }),
                single: async () => ({ data: table === 'agencies' ? agency : null, error: null }),
            };
            return query;
        },
    }),
}));
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));
vi.mock('@/lib/email/send', () => ({ sendEmail }));
const checkSharedRateLimit = vi.fn();
vi.mock('@/lib/shared-rate-limit', () => ({ checkSharedRateLimit }));

async function forgot(email: unknown) {
    const { POST } = await import('./route');
    const res = await POST(new NextRequest('https://evil.example/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', host: 'evil.example' },
        body: JSON.stringify({ email }),
    }));
    await Promise.all(background);
    return { status: res.status, body: await res.json() };
}

describe('POST /api/auth/forgot-password', () => {
    beforeEach(() => {
        background = [];
        authEmail = 'owner@example.com';
        profile = { id: 'u1', agency_id: 'a1', role: 'agency_admin' };
        generateLink.mockReset().mockResolvedValue({ data: { properties: { hashed_token: 'hash-3' } }, error: null });
        sendEmail.mockReset().mockResolvedValue(true);
        checkSharedRateLimit.mockReset().mockResolvedValue({ allowed: true });
        vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com/');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('emails an agency login a link on our own site', async () => {
        expect(await forgot(' Owner@Example.com ')).toEqual({ status: 200, body: { success: true } });

        expect(generateLink).toHaveBeenCalledWith({ type: 'recovery', email: 'owner@example.com' });
        const message = sendEmail.mock.calls[0][0];
        expect(message).toMatchObject({ to: 'owner@example.com', subject: 'Reset your BuildVoiceAI password' });
        expect(message.text).toContain('https://app.example.com/confirm?token_hash=hash-3&type=recovery&next=%2Freset-password');
        expect(message.text).not.toContain('evil.example');
    });

    it("emails a client login in the agency's name and on its domain", async () => {
        profile = { id: 'u1', agency_id: 'a1', client_id: 'c1', role: 'client_admin' };
        await forgot('owner@example.com');

        const message = sendEmail.mock.calls[0][0];
        expect(message).toMatchObject({ fromName: 'Acme Voice', replyTo: 'help@acme.io', subject: 'Reset your Acme Voice password' });
        expect(message.text).toContain('https://portal.acme.io/confirm?');
        expect(message.html + message.text).not.toContain('BuildVoiceAI');
    });

    it('answers the same for an unknown address, and sends nothing', async () => {
        const known = await forgot('owner@example.com');
        sendEmail.mockClear();
        profile = null;
        expect(await forgot('nobody@example.com')).toEqual(known);
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('sends nothing when the profile and the login disagree on the address', async () => {
        authEmail = 'someone-else@example.com';
        await forgot('owner@example.com');
        expect(generateLink).not.toHaveBeenCalled();
    });

    it('refuses a bad address and too many tries', async () => {
        expect((await forgot('nope')).status).toBe(400);
        checkSharedRateLimit.mockResolvedValue({ allowed: false });
        expect((await forgot('owner@example.com')).status).toBe(429);
        expect(background).toHaveLength(0);
    });
});
