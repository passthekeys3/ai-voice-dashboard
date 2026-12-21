import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

type Msg = { role: 'user' | 'assistant'; content: string };
const generate = vi.fn(async (_history: Msg[], ..._rest: unknown[]) => new ReadableStream({ start: (c) => c.close() }));

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ id: 'u1', agency: { id: 'ag1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimitAsync: async () => ({ allowed: true }) }));
vi.mock('@/lib/agent-builder/llm', () => ({
    generateAgentConfigStream: (history: Msg[], ...rest: unknown[]) => generate(history, ...rest),
}));

import { POST } from './route';

async function historySentFor(history: Msg[]): Promise<Msg[]> {
    const res = await POST(new NextRequest('http://localhost/api/agent-builder/generate', {
        method: 'POST',
        body: JSON.stringify({ message: 'latest request', history }),
    }));
    expect(res.status).toBe(200);
    return generate.mock.calls[0][0];
}

/** user, assistant, user, ... numbered from 0 */
const chat = (n: number): Msg[] =>
    Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `m${i}` }));

describe('POST /api/agent-builder/generate history', () => {
    beforeEach(() => {
        generate.mockClear();
        vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    });

    it('keeps the newest messages of a long chat', async () => {
        const sent = await historySentFor(chat(30));
        expect(sent).toHaveLength(20);
        expect(sent[0].content).toBe('m10');
        expect(sent.at(-1)!.content).toBe('m29');
    });

    it('starts with a user message after trimming', async () => {
        const sent = await historySentFor(chat(31));
        expect(sent[0]).toEqual({ role: 'user', content: 'm12' });
        expect(sent.at(-1)!.content).toBe('m30');
    });

    it('passes a short chat through unchanged', async () => {
        expect(await historySentFor(chat(4))).toEqual(chat(4));
    });
});
