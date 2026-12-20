import { describe, it, expect, vi, beforeEach } from 'vitest';

let result: { error: unknown } | 'hang' | 'throw';

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: async () => {
        if (result === 'throw') throw new Error('boom');
        return {
            from: () => ({
                select: () => ({
                    limit: () => (result === 'hang' ? new Promise(() => {}) : Promise.resolve(result)),
                }),
            }),
        };
    },
}));

import { GET, HEAD } from './route';

describe('GET /api/health', () => {
    beforeEach(() => {
        vi.useRealTimers();
    });

    it('returns 200 ok when the database answers', async () => {
        result = { error: null };
        const res = await GET();
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.status).toBe('ok');
        expect(body.checks.database).toBe('ok');
        expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('returns 503 degraded when the query errors, without leaking details', async () => {
        result = { error: { message: 'secret internal detail', code: 'XX000' } };
        const res = await GET();
        expect(res.status).toBe(503);
        const text = JSON.stringify(await res.json());
        expect(text).toContain('degraded');
        expect(text).not.toContain('secret internal detail');
    });

    it('returns 503 when the client cannot be created', async () => {
        result = 'throw';
        expect((await GET()).status).toBe(503);
    });

    it('returns 503 when the database hangs past the timeout', async () => {
        vi.useFakeTimers();
        result = 'hang';
        const pending = GET();
        await vi.advanceTimersByTimeAsync(4100);
        expect((await pending).status).toBe(503);
    });

    it('HEAD mirrors the status with no body', async () => {
        result = { error: null };
        const res = await HEAD();
        expect(res.status).toBe(200);
        expect(await res.text()).toBe('');
    });
});
