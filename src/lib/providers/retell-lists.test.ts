import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    listRetellAgents,
    listRetellCalls,
    listRetellPhoneNumbers,
    pageItems,
    toV3CallFilter,
    MAX_LIST_PAGES,
} from './retell';

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown };
let handler: Handler;
const seen: { method: string; path: string; body?: unknown }[] = [];

beforeEach(() => {
    seen.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
        seen.push({ method: init.method ?? 'GET', path: url.pathname + url.search, body });
        const { status = 200, body: resBody } = handler(url, init);
        return new Response(JSON.stringify(resBody), { status, headers: { 'content-type': 'application/json' } });
    }));
});
afterEach(() => vi.unstubAllGlobals());

describe('pageItems', () => {
    it('reads the paginated shape and stops when has_more is false', () => {
        expect(pageItems({ items: [1, 2], pagination_key: 'k', has_more: true })).toEqual({ items: [1, 2], next: 'k' });
        expect(pageItems({ items: [1], pagination_key: 'k', has_more: false })).toEqual({ items: [1], next: undefined });
        expect(pageItems([3])).toEqual({ items: [3] });
        expect(pageItems(null)).toEqual({ items: [] });
    });
});

describe('listRetellAgents', () => {
    it('uses POST /v2/list-agents, pages, keeps voice agents and reads each in full', async () => {
        handler = (url) => {
            if (url.pathname === '/v2/list-agents') {
                const key = url.searchParams.get('pagination_key');
                return key
                    ? { body: { items: [{ agent_id: 'a2', channel: 'voice' }], has_more: false } }
                    : { body: { items: [{ agent_id: 'a1', channel: 'voice' }, { agent_id: 'c1', channel: 'chat' }], pagination_key: 'p2', has_more: true } };
            }
            if (url.pathname.startsWith('/get-agent/')) {
                const id = url.pathname.split('/').pop();
                return { body: { agent_id: id, agent_name: `Agent ${id}`, voice_id: 'v' } };
            }
            return { status: 404, body: {} };
        };
        const agents = await listRetellAgents('key');
        expect(agents.map((a) => a.agent_id)).toEqual(['a1', 'a2']);
        expect(seen[0]).toMatchObject({ method: 'POST', path: '/v2/list-agents?limit=1000' });
        expect(seen.some((s) => s.path.includes('/list-agents') && !s.path.startsWith('/v2/'))).toBe(false);
        expect(seen.filter((s) => s.path.startsWith('/get-agent/')).map((s) => s.path).sort()).toEqual(['/get-agent/a1', '/get-agent/a2']);
    });

    it('skips an agent whose detail fails but surfaces a bad key', async () => {
        handler = (url) => {
            if (url.pathname === '/v2/list-agents') return { body: { items: [{ agent_id: 'a1' }, { agent_id: 'a2' }], has_more: false } };
            if (url.pathname === '/get-agent/a2') return { status: 404, body: {} };
            return { body: { agent_id: 'a1', agent_name: 'A1', voice_id: 'v' } };
        };
        expect((await listRetellAgents('key')).map((a) => a.agent_id)).toEqual(['a1']);

        handler = () => ({ status: 401, body: {} });
        await expect(listRetellAgents('bad')).rejects.toThrow('401');
    });

    it('stops after MAX_LIST_PAGES even if the cursor never ends', async () => {
        handler = (url) => (url.pathname === '/v2/list-agents'
            ? { body: { items: [], pagination_key: 'again', has_more: true } }
            : { body: {} });
        await listRetellAgents('key');
        expect(seen.filter((s) => s.path.startsWith('/v2/list-agents')).length).toBe(MAX_LIST_PAGES);
    });
});

describe('listRetellCalls', () => {
    it('uses POST /v3/list-calls with typed filters and fills ended calls from get-call', async () => {
        handler = (url) => {
            if (url.pathname === '/v3/list-calls') {
                return { body: { items: [
                    { call_id: 'c1', agent_id: 'a1', call_status: 'ended', start_timestamp: 1 },
                    { call_id: 'c2', agent_id: 'a1', call_status: 'ongoing', start_timestamp: 2 },
                ], has_more: false } };
            }
            if (url.pathname === '/v2/get-call/c1') return { body: { call_id: 'c1', transcript: 'hello', recording_url: 'https://r' } };
            return { status: 404, body: {} };
        };
        const calls = await listRetellCalls('key', { filter_criteria: { agent_id: ['a1'] }, limit: 100, sort_order: 'descending' });
        expect(seen[0]).toMatchObject({
            method: 'POST',
            path: '/v3/list-calls',
            body: { filter_criteria: { agent: [{ agent_id: 'a1' }] }, sort_order: 'descending', limit: 100 },
        });
        expect(calls[0]).toMatchObject({ call_id: 'c1', transcript: 'hello', call_status: 'ended' });
        expect(calls[1].transcript).toBeUndefined();
        expect(seen.some((s) => s.path === '/v2/get-call/c2')).toBe(false);
    });

    it('summaryOnly makes one request', async () => {
        handler = () => ({ body: { items: [{ call_id: 'c1', call_status: 'ended' }], has_more: false } });
        await listRetellCalls('key', { limit: 5 }, { summaryOnly: true });
        expect(seen).toHaveLength(1);
    });

    it('keeps the summary when get-call fails', async () => {
        handler = (url) => (url.pathname === '/v3/list-calls'
            ? { body: { items: [{ call_id: 'c1', call_status: 'ended' }], has_more: false } }
            : { status: 500, body: {} });
        const calls = await listRetellCalls('key', { limit: 5 });
        expect(calls).toEqual([{ call_id: 'c1', call_status: 'ended' }]);
    });
});

describe('toV3CallFilter', () => {
    it('translates the old filter shape', () => {
        expect(toV3CallFilter({ agent_id: ['a', 'b'], call_status: ['ongoing'], start_timestamp: { lower_threshold: 5, upper_threshold: 9 } })).toEqual({
            agent: [{ agent_id: 'a' }, { agent_id: 'b' }],
            call_status: { type: 'enum', op: 'in', value: ['ongoing'] },
            start_timestamp: { type: 'range', op: 'bt', value: [5, 9] },
        });
        expect(toV3CallFilter({})).toBeUndefined();
        expect(toV3CallFilter(undefined)).toBeUndefined();
    });
});

describe('listRetellPhoneNumbers', () => {
    it('uses GET /v2/list-phone-numbers and pages', async () => {
        handler = (url) => (url.searchParams.get('pagination_key')
            ? { body: { items: [{ phone_number: '+2' }], has_more: false } }
            : { body: { items: [{ phone_number: '+1' }], pagination_key: 'n', has_more: true } });
        const numbers = await listRetellPhoneNumbers('key');
        expect(numbers.map((n) => n.phone_number)).toEqual(['+1', '+2']);
        expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual(['GET /v2/list-phone-numbers', 'GET /v2/list-phone-numbers?pagination_key=n']);
    });
});
