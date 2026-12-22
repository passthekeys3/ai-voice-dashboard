import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'crypto';

const rpc = vi.fn();
let answer: () => Promise<{ data: unknown; error: unknown }>;

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        rpc: (...args: unknown[]) => {
            rpc(...args);
            return { abortSignal: () => answer() };
        },
    }),
}));

import { checkSharedRateLimit } from './shared-rate-limit';

const config = { windowMs: 60_000, maxRequests: 2 };
const counted = (hits: number) => async () => ({ data: [{ hits, reset_seconds: 30 }], error: null });
const logged = () => JSON.stringify(vi.mocked(console.error).mock.calls);

beforeEach(() => {
    rpc.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('checkSharedRateLimit', () => {
    it('allows up to the limit and blocks after it, from the returned count', async () => {
        vi.useFakeTimers({ now: 1_000_000 });
        answer = counted(1);
        expect(await checkSharedRateLimit('a', config)).toEqual({ allowed: true, remaining: 1, resetTime: 1_030_000 });
        answer = counted(2);
        expect(await checkSharedRateLimit('a', config)).toMatchObject({ allowed: true, remaining: 0 });
        answer = counted(3);
        expect(await checkSharedRateLimit('a', config)).toMatchObject({ allowed: false, remaining: 0 });
        expect(console.error).not.toHaveBeenCalled();
    });

    it('sends only a hash of the identifier', async () => {
        const identifier = 'resend-verification:email:owner@example.com';
        answer = counted(1);
        await checkSharedRateLimit(identifier, config);
        expect(rpc).toHaveBeenCalledWith('check_rate_limit', {
            p_key: createHash('sha256').update(identifier).digest('hex'),
            p_window_seconds: 60,
        });
        expect(JSON.stringify(rpc.mock.calls)).not.toContain('owner@example.com');
    });

    it.each([
        ['a returned error', async () => ({ data: null, error: { code: '42883', message: 'missing function' } })],
        ['a thrown error', async () => { throw new Error('network down'); }],
        ['an empty result', async () => ({ data: [], error: null })],
        ['an invalid row', async () => ({ data: [{ hits: null, reset_seconds: 30 }], error: null })],
    ])('on %s, falls back to memory and still blocks over the limit', async (name, failing) => {
        const identifier = `${name}:owner@example.com`;
        answer = failing;
        expect((await checkSharedRateLimit(identifier, config)).allowed).toBe(true);
        expect((await checkSharedRateLimit(identifier, config)).allowed).toBe(true);
        expect((await checkSharedRateLimit(identifier, config)).allowed).toBe(false);
        expect(console.error).toHaveBeenCalledTimes(3);
        expect(logged()).not.toContain('owner@example.com');
    });
});
