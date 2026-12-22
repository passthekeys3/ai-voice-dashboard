import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

let allowed: boolean;
const limit = vi.fn();
const generate = vi.fn(async () => new ReadableStream({ start: (c) => c.close() }));

vi.mock('@/lib/shared-rate-limit', () => ({
    checkSharedRateLimit: async (...args: unknown[]) => {
        limit(...args);
        return { allowed, remaining: 0, resetTime: Date.now() + 1000 };
    },
}));
vi.mock('@/lib/agent-builder/llm', () => ({ generateAgentConfigStream: () => generate() }));

import { POST } from './route';

const preview = () => POST(new NextRequest('http://localhost/api/landing/generate-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '3.3.3.3' },
    body: JSON.stringify({ prompt: 'A dental receptionist' }),
}));

describe('POST /api/landing/generate-preview', () => {
    beforeEach(() => {
        allowed = true;
        limit.mockClear();
        generate.mockClear();
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    });
    afterEach(() => { vi.unstubAllEnvs(); });

    it('generates a preview within the limit, counted apart from the proxy', async () => {
        expect((await preview()).status).toBe(200);
        expect(generate).toHaveBeenCalledOnce();
        expect(limit).toHaveBeenCalledWith('landing-preview:3.3.3.3', { windowMs: 3_600_000, maxRequests: 3 });
    });

    it('returns 429 over the limit and does not call the AI', async () => {
        allowed = false;
        expect((await preview()).status).toBe(429);
        expect(generate).not.toHaveBeenCalled();
    });
});
