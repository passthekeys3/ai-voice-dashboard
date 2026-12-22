import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const createUser = vi.fn();
const generateLink = vi.fn();
const sendEmail = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
    createClient: () => ({
        auth: { admin: { createUser, generateLink, deleteUser: vi.fn() } },
        from: () => ({
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'agency-1' }, error: null }) }) }),
            update: () => ({ eq: async () => ({ error: null }) }),
            upsert: async () => ({ error: null }),
        }),
    }),
}));
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
vi.mock('@/lib/email/send', () => ({ sendEmail }));

function signupRequest(promoCode?: string) {
    return new NextRequest('http://localhost/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            email: 'owner@example.com',
            password: 'Passw0rdOK',
            fullName: 'Test Owner',
            agencyName: 'Test Agency',
            promoCode,
            _t: 30,
        }),
    });
}

describe('POST /api/auth/signup promo codes', () => {
    beforeEach(() => {
        vi.resetModules();
        createUser.mockReset();
        createUser.mockResolvedValue({ data: { user: null }, error: null });
        process.env.BETA_PROMO_CODE = 'BETA2026';
    });

    afterEach(() => {
        delete process.env.BETA_PROMO_CODE;
        delete process.env.BETA_TRIAL_END_DATE;
    });

    it('rejects a beta code whose end date has passed, before creating the user', async () => {
        process.env.BETA_TRIAL_END_DATE = '2020-01-01';
        const { POST } = await import('./route');

        const res = await POST(signupRequest('beta2026'));

        expect(res.status).toBe(400);
        expect((await res.json()).error).toMatch(/expired/i);
        expect(createUser).not.toHaveBeenCalled();
    });

    it('rejects a beta code with an unparseable end date', async () => {
        process.env.BETA_TRIAL_END_DATE = 'not-a-date';
        const { POST } = await import('./route');

        const res = await POST(signupRequest('BETA2026'));

        expect(res.status).toBe(400);
        expect(createUser).not.toHaveBeenCalled();
    });

    it('accepts a beta code whose end date is in the future', async () => {
        process.env.BETA_TRIAL_END_DATE = '2099-12-31';
        const { POST } = await import('./route');

        await POST(signupRequest('BETA2026'));

        expect(createUser).toHaveBeenCalledOnce();
    });

    it('still rejects an unknown code as invalid', async () => {
        process.env.BETA_TRIAL_END_DATE = '2099-12-31';
        const { POST } = await import('./route');

        const res = await POST(signupRequest('NOPE'));

        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('Invalid promo code');
        expect(createUser).not.toHaveBeenCalled();
    });
});

describe('POST /api/auth/signup "How did you hear about us"', () => {
    beforeEach(() => {
        vi.resetModules();
        createUser.mockReset();
        createUser.mockResolvedValue({ data: { user: null }, error: null });
    });

    function heardRequest(extra: Record<string, unknown>) {
        return new NextRequest('http://localhost/api/auth/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: 'owner@example.com',
                password: 'Passw0rdOK',
                fullName: 'Test Owner',
                agencyName: 'Test Agency',
                _t: 30,
                ...extra,
            }),
        });
    }

    it('stores the AI assistant and what they asked in the user metadata', async () => {
        const { POST } = await import('./route');
        await POST(heardRequest({ heardFrom: 'claude', aiPrompt: 'white label voice ai for agencies' }));
        expect(createUser.mock.calls[0][0].user_metadata).toMatchObject({
            heard_from: 'claude',
            ai_prompt: 'white label voice ai for agencies',
        });
    });

    it('stores nothing extra when the question is skipped or the answer is unknown', async () => {
        const { POST } = await import('./route');
        await POST(heardRequest({ heardFrom: 'not-a-choice', aiPrompt: 'x' }));
        const meta = createUser.mock.calls[0][0].user_metadata;
        expect(meta.heard_from).toBeUndefined();
        expect(meta.ai_prompt).toBeUndefined();
    });
});

describe('POST /api/auth/signup verification email', () => {
    beforeEach(() => {
        vi.resetModules();
        createUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
        generateLink.mockReset().mockResolvedValue({ data: { properties: { hashed_token: 'hash-1' } }, error: null });
        sendEmail.mockReset().mockResolvedValue(true);
        process.env.NEXT_PUBLIC_APP_URL = 'https://app.example.com/';
    });

    afterEach(() => {
        delete process.env.NEXT_PUBLIC_APP_URL;
        delete process.env.SKIP_EMAIL_VERIFICATION;
    });

    function request() {
        return new NextRequest('https://evil.example/api/auth/signup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', host: 'evil.example' },
            body: JSON.stringify({
                email: 'owner@example.com',
                password: 'Passw0rdOK',
                fullName: 'Test Owner',
                agencyName: 'Test Agency',
                _t: 30,
            }),
        });
    }

    it('emails one confirm link built from the app URL, not the request host', async () => {
        const { POST } = await import('./route');
        const body = await (await POST(request())).json();

        expect(generateLink).toHaveBeenCalledWith({ type: 'magiclink', email: 'owner@example.com' });
        expect(sendEmail).toHaveBeenCalledOnce();
        expect(sendEmail.mock.calls[0][0].to).toBe('owner@example.com');
        expect(sendEmail.mock.calls[0][0].text).toContain('https://app.example.com/confirm?token_hash=hash-1&type=email&next=%2F');
        expect(body.success).toBe(true);
        expect(body.verificationEmailFailed).toBeUndefined();
    });

    it.each([
        ['the email is not sent', () => sendEmail.mockResolvedValue(false)],
        ['no link can be generated', () => generateLink.mockResolvedValue({ data: null, error: { status: 500 } })],
    ])('still succeeds, with a flag, when %s', async (_name, arrange) => {
        arrange();
        const { POST } = await import('./route');
        const res = await POST(request());

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ success: true, verificationEmailFailed: true });
    });

    it('sends only the welcome email when verification is skipped', async () => {
        process.env.SKIP_EMAIL_VERIFICATION = 'true';
        const { POST } = await import('./route');
        await POST(request());

        expect(generateLink).not.toHaveBeenCalled();
        expect(sendEmail).toHaveBeenCalledOnce();
        expect(sendEmail.mock.calls[0][0].subject).toMatch(/welcome/i);
    });
});
