import { describe, it, expect, vi, afterEach } from 'vitest';
import { publishRetellAgent, getRetellAgent, deleteRetellAgent } from './retell';

const json = (body: string) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
const agent = JSON.stringify({ agent_id: 'a1', version: 7, is_published: false });

/** GETs answer with `get`, everything else with `other` */
function stub(get: string, other: string) {
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit = {}) => json(init.method ? other : get)));
}

afterEach(() => vi.unstubAllGlobals());

describe('Retell empty response bodies', () => {
    it('accepts an empty body from publish-agent-version', async () => {
        stub(agent, '');
        await expect(publishRetellAgent('k', 'a1')).resolves.toBe(true);
    });

    it('accepts an empty body from a void DELETE', async () => {
        stub('', '');
        await expect(deleteRetellAgent('k', 'a1')).resolves.toBeUndefined();
    });

    it('still throws on a malformed non-empty body', async () => {
        stub(agent, '{oops');
        await expect(publishRetellAgent('k', 'a1')).rejects.toThrow('invalid JSON');
    });

    it('still throws on an empty body from a GET', async () => {
        stub('', '');
        await expect(getRetellAgent('k', 'a1')).rejects.toThrow('invalid JSON');
    });
});
