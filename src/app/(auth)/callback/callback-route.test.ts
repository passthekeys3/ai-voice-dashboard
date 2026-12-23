import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ profile: null as { id: string } | null, agencyAddress: false, signOut: vi.fn() }));

vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: async () => ({
        auth: {
            exchangeCodeForSession: async () => ({ error: null }),
            getUser: async () => ({ data: { user: { id: 'u1', email_confirmed_at: '2020-01-01T00:00:00Z' } } }),
            signOut: state.signOut,
        },
    }),
    createServiceClient: () => ({
        from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: state.profile }) }) }) }),
    }),
}));
vi.mock('@/lib/getAgencyFromDomain', () => ({ isAgencyAddress: async () => state.agencyAddress }));

import { GET } from './route';

const signIn = async (origin: string) =>
    (await GET(new NextRequest(`${origin}/callback?code=abc&next=%2F`, { headers: { host: new URL(origin).host } }))).headers.get('location');

beforeEach(() => {
    state.profile = null;
    state.agencyAddress = false;
    state.signOut.mockReset();
});

describe('Google sign-in callback', () => {
    it('offers a new agency account on our own site', async () => {
        expect(await signIn('https://buildvoiceai.com')).toBe('https://buildvoiceai.com/complete-signup');
        expect(state.signOut).not.toHaveBeenCalled();
    });

    it('signs an unknown login back out on an agency address, and says why', async () => {
        state.agencyAddress = true;
        expect(await signIn('https://voice.agency.com')).toBe('https://voice.agency.com/login?error=no_account');
        expect(state.signOut).toHaveBeenCalledWith({ scope: 'local' });
    });

    it('lets an invited client straight in there', async () => {
        state.agencyAddress = true;
        state.profile = { id: 'u1' };
        expect(await signIn('https://voice.agency.com')).toBe('https://voice.agency.com/');
        expect(state.signOut).not.toHaveBeenCalled();
    });

    it('says so when the sign-in was cancelled at Google', async () => {
        const res = await GET(new NextRequest('https://buildvoiceai.com/callback?error=access_denied', { headers: { host: 'buildvoiceai.com' } }));
        expect(res.headers.get('location')).toBe('https://buildvoiceai.com/login?error=google_failed');
    });
});
