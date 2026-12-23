import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const updateUserById = vi.fn();
vi.mock('@vercel/functions', () => ({ waitUntil: vi.fn() }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn(async () => true) }));
vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'ana@example.com', user_metadata: { full_name: 'Ana Ruiz' } } } }) },
    }),
    createServiceClient: () => ({
        auth: { admin: { updateUserById } },
        from: (table: string) => ({
            select: () => ({ eq: () => ({ single: async () => ({ data: null }) }) }),
            insert: () => table === 'agencies'
                ? { select: () => ({ single: async () => ({ data: { id: 'agency-1' }, error: null }) }) }
                : Promise.resolve({ error: null }),
        }),
    }),
}));

const { POST } = await import('./route');
const post = (body: unknown) => POST(new NextRequest('http://localhost/api/auth/complete-signup', { method: 'POST', body: JSON.stringify(body) }));

describe('POST /api/auth/complete-signup (Google)', () => {
    beforeEach(() => {
        updateUserById.mockReset();
        updateUserById.mockResolvedValue({ error: null });
    });

    it('adds what they described and picked to their existing details', async () => {
        const plan_choice = { tier: 'starter', interval: 'monthly', planType: 'self_service' };
        expect((await post({ intent: { builder_prompt: 'A receptionist', plan_choice, role: 'x' } })).status).toBe(200);
        expect(updateUserById).toHaveBeenCalledWith('u1', { user_metadata: { full_name: 'Ana Ruiz', builder_prompt: 'A receptionist', plan_choice } });
    });

    it('changes nothing when there is nothing to keep', async () => {
        expect((await post({})).status).toBe(200);
        expect(updateUserById).not.toHaveBeenCalled();
    });

    it('still creates the account when the choices cannot be saved', async () => {
        updateUserById.mockResolvedValue({ error: { status: 500 } });
        expect((await post({ intent: { builder_prompt: 'A receptionist' } })).status).toBe(200);
    });

    it('refuses a beta code past its end date, like the email signup', async () => {
        vi.stubEnv('BETA_PROMO_CODE', 'BETA');
        vi.stubEnv('BETA_TRIAL_END_DATE', '2020-01-01');
        const response = await post({ promoCode: 'beta' });
        expect([response.status, (await response.json()).error]).toEqual([400, expect.stringContaining('has expired')]);
        vi.stubEnv('BETA_TRIAL_END_DATE', '2999-01-01');
        expect((await post({ promoCode: 'beta' })).status).toBe(200);
        expect((await post({ promoCode: 'nope' })).status).toBe(400);
        vi.unstubAllEnvs();
    });
});
