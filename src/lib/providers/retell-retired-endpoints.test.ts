import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { publishRetellAgent, createRetellWebCall, getRetellAgentVersions } from './retell';

type Call = { method: string; path: string; body?: Record<string, unknown> };
let calls: Call[];
let respond: (c: Call) => unknown;

beforeEach(() => {
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const c: Call = { method: init.method ?? 'GET', path: url.pathname, body: typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined };
        calls.push(c);
        return new Response(JSON.stringify(respond(c) ?? {}), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
});
afterEach(() => vi.unstubAllGlobals());

describe('publishRetellAgent', () => {
    it('publishes the latest draft version through /publish-agent-version', async () => {
        respond = (c) => c.path.startsWith('/get-agent/') ? { agent_id: 'a1', version: 7, is_published: false } : {};
        expect(await publishRetellAgent('k', 'a1')).toBe(true);
        expect(calls.map(c => `${c.method} ${c.path}`)).toEqual(['GET /get-agent/a1', 'POST /publish-agent-version/a1']);
        expect(calls[1].body).toEqual({ version: 7 });
        expect(calls.some(c => c.path.startsWith('/publish-agent/'))).toBe(false);
    });

    it('does nothing when the latest version is already published', async () => {
        respond = () => ({ agent_id: 'a1', version: 7, is_published: true });
        expect(await publishRetellAgent('k', 'a1')).toBe(false);
        expect(calls).toHaveLength(1);
    });
});

describe('createRetellWebCall', () => {
    it('uses /v3/create-web-call and passes on what the browser SDK needs', async () => {
        respond = () => ({ call_id: 'c1', access_token: 'tok', transport: 'gateway', ice_servers: [{ urls: 'stun:x' }], agent_id: 'a1' });
        const s = await createRetellWebCall('k', 'a1');
        expect(calls[0]).toMatchObject({ method: 'POST', path: '/v3/create-web-call', body: { agent_id: 'a1' } });
        expect(s).toEqual({ call_id: 'c1', access_token: 'tok', transport: 'gateway', ice_servers: [{ urls: 'stun:x' }] });
    });
});

describe('getRetellAgentVersions', () => {
    it('reads /list-agent-versions, paged or plain', async () => {
        respond = () => ({ items: [{ agent_id: 'a1', version: 1 }], has_more: false });
        expect(await getRetellAgentVersions('k', 'a1')).toHaveLength(1);
        expect(calls[0].path).toBe('/list-agent-versions/a1');
        respond = () => [{ agent_id: 'a1', version: 1 }, { agent_id: 'a1', version: 2 }];
        expect(await getRetellAgentVersions('k', 'a1')).toHaveLength(2);
    });
});
