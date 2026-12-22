import { describe, it, expect, vi, afterEach } from 'vitest';
import { checkRateLimit } from './rate-limit';

const config = { windowMs: 60_000, maxRequests: 2 };

describe('checkRateLimit', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('blocks after the limit', () => {
        expect(checkRateLimit('blocks', config)).toMatchObject({ allowed: true, remaining: 1 });
        expect(checkRateLimit('blocks', config)).toMatchObject({ allowed: true, remaining: 0 });
        expect(checkRateLimit('blocks', config)).toMatchObject({ allowed: false, remaining: 0 });
    });

    it('allows again once the window has passed', () => {
        vi.useFakeTimers();
        for (let i = 0; i < 3; i++) checkRateLimit('resets', config);
        vi.advanceTimersByTime(config.windowMs);
        expect(checkRateLimit('resets', config).allowed).toBe(false);
        vi.advanceTimersByTime(1);
        expect(checkRateLimit('resets', config)).toMatchObject({ allowed: true, remaining: 1 });
    });
});
