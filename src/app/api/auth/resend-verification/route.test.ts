import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { checkRateLimit } from '@/lib/rate-limit';

let profile: { id: string; full_name: string } | null;
let user: { email: string; email_confirmed_at?: string } | null;
let background: Promise<unknown>[] = [];
const ilike = vi.fn();
const listUsers = vi.fn();
const generateLink = vi.fn();
const sendEmail = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: {
            admin: { getUserById: async () => ({ data: { user } }), generateLink, listUsers },
        },
        from: () => {
            const query = {
                select: () => query,
                ilike: (...args: unknown[]) => { ilike(...args); return query; },
                is: () => query,
                limit: () => query,
                maybeSingle: async () => ({ data: profile, error: null }),
            };
            return query;
        },
    }),
}));
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => { background.push(p); } }));
vi.mock('@/lib/email/send', () => ({ sendEmail }));
// Count in memory here; the database counter has its own tests
vi.mock('@/lib/shared-rate-limit', () => ({
    // Imported on each call so vi.resetModules() clears the counts
    checkSharedRateLimit: async (...args: Parameters<typeof checkRateLimit>) =>
        (await import('@/lib/rate-limit')).checkRateLimit(...args),
}));

async function resend(email: unknown, ip = '1.1.1.1') {
    const { POST } = await import('./route');
    const res = await POST(new NextRequest('https://evil.example/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ email }),
    }));
    await Promise.all(background);
    return { status: res.status, body: await res.json() };
}

describe('POST /api/auth/resend-verification', () => {
    beforeEach(() => {
        vi.resetModules(); // also clears the in-memory rate limiter
        background = [];
        profile = { id: 'user-1', full_name: 'Test Owner' };
        user = { email: 'owner@example.com' };
        ilike.mockReset();
        generateLink.mockReset().mockResolvedValue({ data: { properties: { hashed_token: 'hash-2' } }, error: null });
        sendEmail.mockReset().mockResolvedValue(true);
    });

    it('sends a fresh link to an unconfirmed user', async () => {
        expect((await resend(' Owner@Example.com ')).status).toBe(200);
        expect(sendEmail).toHaveBeenCalledOnce();
        expect(sendEmail.mock.calls[0][0].text).toContain('/confirm?token_hash=hash-2&type=email');
        expect(sendEmail.mock.calls[0][0].text).not.toContain('evil.example');
        expect(listUsers).not.toHaveBeenCalled();
    });

    it('answers identically for unknown and confirmed accounts, and sends nothing', async () => {
        const sent = await resend('owner@example.com');
        sendEmail.mockClear();
        generateLink.mockClear();

        user = { email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
        const confirmed = await resend('owner@example.com');
        profile = null;
        const unknown = await resend('nobody@example.com');

        expect(confirmed).toEqual(sent);
        expect(unknown).toEqual(sent);
        expect(generateLink).not.toHaveBeenCalled();
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('treats wildcards in the address literally', async () => {
        await resend('a_b%c@example.com');
        expect(ilike).toHaveBeenCalledWith('email', 'a\\_b\\%c@example.com');
    });

    it('rejects an invalid email', async () => {
        expect((await resend('not-an-email')).status).toBe(400);
        expect((await resend(42)).status).toBe(400);
        expect(background).toHaveLength(0);
    });

    it('limits per email across IPs', async () => {
        for (let i = 0; i < 3; i++) expect((await resend('owner@example.com', `2.2.2.${i}`)).status).toBe(200);
        expect((await resend('owner@example.com', '2.2.2.9')).status).toBe(429);
    });

    it('limits per IP across emails', async () => {
        for (let i = 0; i < 10; i++) expect((await resend(`a${i}@example.com`)).status).toBe(200);
        expect((await resend('z@example.com')).status).toBe(429);
    });
});
