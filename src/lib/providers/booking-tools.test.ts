import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setRetellBookingTools } from './retell';
import { setVapiBookingTools } from './vapi';
import { BOOKING_TOOL_NAMES } from '@/lib/booking/live-booking';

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

describe('setRetellBookingTools', () => {
    it('replaces only the booking tools on the LLM, then publishes', async () => {
        respond = (c) => {
            if (c.path === '/get-agent/a1') return { agent_id: 'a1', version: 2, is_published: false, response_engine: { llm_id: 'llm1' } };
            if (c.path === '/get-retell-llm/llm1') return { llm_id: 'llm1', general_tools: [{ type: 'end_call', name: 'end_call' }, { type: 'custom', name: 'check_availability', url: 'old' }] };
            return {};
        };
        const ok = await setRetellBookingTools('k', 'a1', [{ type: 'custom', name: 'check_availability', url: 'new' }], BOOKING_TOOL_NAMES);
        expect(ok).toBe(true);
        const upd = calls.find(c => c.path === '/update-retell-llm/llm1')!;
        expect(upd.body).toEqual({ general_tools: [{ type: 'end_call', name: 'end_call' }, { type: 'custom', name: 'check_availability', url: 'new' }] });
        expect(calls.some(c => c.path === '/publish-agent-version/a1')).toBe(true);
    });
});

describe('setVapiBookingTools', () => {
    it('keeps the model and other tools, swapping only booking tools', async () => {
        respond = (c) => c.method === 'GET'
            ? { id: 'as1', model: { provider: 'openai', model: 'gpt-6-luna', messages: [{ role: 'system', content: 'Hi' }], tools: [{ type: 'endCall' }, { type: 'function', function: { name: 'book_appointment' } }] } }
            : {};
        await setVapiBookingTools('k', 'as1', [], BOOKING_TOOL_NAMES);
        const patch = calls.find(c => c.method === 'PATCH')!;
        expect(patch.body).toEqual({ model: { provider: 'openai', model: 'gpt-6-luna', messages: [{ role: 'system', content: 'Hi' }], tools: [{ type: 'endCall' }] } });
    });
});
