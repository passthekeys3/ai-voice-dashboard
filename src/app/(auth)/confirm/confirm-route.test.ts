import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let verifyResult: { error: unknown } = { error: null };
const verifyCalls: unknown[] = [];

vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: async () => ({
        auth: {
            verifyOtp: async (args: unknown) => {
                verifyCalls.push(args);
                return verifyResult;
            },
        },
    }),
}));

beforeEach(() => {
    verifyResult = { error: null };
    verifyCalls.length = 0;
});

async function hit(query: string) {
    const { GET } = await import('./route');
    const res = await GET(new NextRequest(`https://portal.acme.io/confirm?${query}`));
    return res.headers.get('location');
}

describe('GET /confirm', () => {
    it('verifies the token and redirects on the same host', async () => {
        expect(await hit('token_hash=abc&type=invite&next=/reset-password')).toBe('https://portal.acme.io/reset-password');
        expect(verifyCalls).toEqual([{ type: 'invite', token_hash: 'abc' }]);
    });

    it('blocks open redirects', async () => {
        expect(await hit('token_hash=abc&type=invite&next=//evil.com')).toBe('https://portal.acme.io/');
        expect(await hit('token_hash=abc&type=invite&next=https://evil.com')).toBe('https://portal.acme.io/');
    });

    it('rejects unknown types and failed verification', async () => {
        expect(await hit('token_hash=abc&type=signup')).toMatch(/\/login\?error=/);
        verifyResult = { error: { message: 'expired' } };
        expect(await hit('token_hash=abc&type=invite')).toMatch(/\/login\?error=/);
    });
});
