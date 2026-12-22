import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

let impersonateCookie: string | undefined;
let signedInEmail: string | null = null;

vi.mock('next/headers', () => ({
    cookies: async () => ({
        get: (name: string) => (name === 'admin_impersonate' && impersonateCookie ? { value: impersonateCookie } : undefined),
        getAll: () => [],
        set: () => {},
    }),
}));
vi.mock('@supabase/ssr', () => ({
    createServerClient: () => ({
        kind: 'user',
        auth: { getUser: async () => ({ data: { user: signedInEmail ? { email: signedInEmail } : null } }) },
    }),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ kind: 'service' }) }));

async function clientKind() {
    const { createClient } = await import('./server');
    return (await createClient() as unknown as { kind: string }).kind;
}

describe('createClient', () => {
    beforeEach(() => {
        vi.stubEnv('ADMIN_EMAILS', 'owner@platform.test');
        impersonateCookie = undefined;
        signedInEmail = null;
    });
    afterEach(() => vi.unstubAllEnvs());

    it('returns the service client to a platform admin who is impersonating', async () => {
        impersonateCookie = 'agency-1';
        signedInEmail = 'owner@platform.test';
        expect(await clientKind()).toBe('service');
    });

    it('ignores the cookie when the signed-in user is not a platform admin', async () => {
        impersonateCookie = 'agency-1';
        signedInEmail = 'someone@customer.test';
        expect(await clientKind()).toBe('user');
    });

    it('ignores the cookie when nobody is signed in', async () => {
        impersonateCookie = 'agency-1';
        expect(await clientKind()).toBe('user');
    });

    it('gives an admin who is not impersonating a normal client', async () => {
        signedInEmail = 'owner@platform.test';
        expect(await clientKind()).toBe('user');
    });
});
