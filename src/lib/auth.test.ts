import { describe, it, expect, vi, beforeEach } from 'vitest';

let user: { id: string; email: string; user_metadata: Record<string, unknown> } | null;
let profile: { data: unknown; error: unknown };

vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: async () => ({
        auth: { getUser: async () => ({ data: { user } }) },
        from: () => ({ select: () => ({ eq: () => ({ single: async () => profile, maybeSingle: async () => profile }) }) }),
    }),
    createServiceClient: vi.fn(),
}));

import { requireAuth } from './auth';

describe('requireAuth without an account', () => {
    beforeEach(() => {
        user = { id: 'u1', email: 'a@example.com', user_metadata: {} };
        profile = { data: null, error: null };
    });

    it('sends someone who left Google sign-up halfway back to the last step', async () => {
        await expect(requireAuth()).rejects.toThrow('redirect /complete-signup');
    });

    it('sends a signed-out visitor to login', async () => {
        user = null;
        await expect(requireAuth()).rejects.toThrow('redirect /login');
    });

    it('never offers a client login an agency of its own', async () => {
        user!.user_metadata.role = 'client_member';
        await expect(requireAuth()).rejects.toThrow('redirect /login');
    });

    it('does not mistake a failed lookup for a missing account', async () => {
        profile = { data: null, error: { code: '500' } };
        await expect(requireAuth()).rejects.toThrow('redirect /login');
    });
});
