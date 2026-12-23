import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { TOOL_GUIDE } from '@/lib/assistants/tool-guide';
import { fakeSupabase, type Row, type Tables } from './fake-supabase';

const uuid = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
const [AGENCY, OTHER_AGENCY, USER, CLIENT, OTHER_CLIENT, AGENT, OTHER_AGENT, NUMBER, CALL, OTHER_CALL] = Array.from({ length: 10 }, (_, i) => uuid(i + 1));
const ISSUER = 'https://project.supabase.test/auth/v1';

const state = vi.hoisted(() => ({
    tables: {} as Record<string, Record<string, unknown>[]>,
    writes: [] as { table: string; op: string; rows: Record<string, unknown>[] }[],
    /** Supabase's answer to the token check */
    signIn: null as unknown as () => Response,
    /** Voice provider requests */
    provider: null as unknown as (url: string) => Response,
    allowed: true,
    limitKeys: [] as string[],
    builder: null as unknown as Record<string, unknown>,
}));
const retell = vi.hoisted(() => ({
    getRetellAgent: vi.fn(), updateRetellAgent: vi.fn(), getRetellLLM: vi.fn(), updateRetellLLM: vi.fn(),
    publishRetellAgent: vi.fn(), ensureRetellDraft: vi.fn(), resolveRetellVoiceModel: vi.fn(async () => null),
}));

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => fakeSupabase(state.tables, state.writes),
    createTokenClient: () => fakeSupabase(state.tables, state.writes),
}));
vi.mock('@/lib/shared-rate-limit', () => ({
    checkSharedRateLimit: async (key: string) => {
        state.limitKeys.push(key);
        return { allowed: state.allowed, remaining: 0, resetTime: 0 };
    },
}));
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));
vi.mock('@/lib/providers/retell', async (original) => ({ ...(await original<object>()), ...retell }));
vi.mock('@/lib/agent-builder/llm', async (original) => ({
    ...(await original<object>()),
    generateAgentConfigStream: async () => new Response(
        `${JSON.stringify({ type: 'text_delta', text: '{' })}\n${JSON.stringify(state.builder)}\n`,
    ).body,
}));

const { GET, POST } = await import('@/app/api/mcp/route');
const { GET: getMetadata } = await import('@/app/.well-known/oauth-protected-resource/[[...path]]/route');

function token(claims: Row = {}) {
    const body = { sub: USER, iss: ISSUER, exp: Math.floor(Date.now() / 1000) + 3600, client_id: 'assistant-1', email: 'owner@agency.test', ...claims };
    return ['e30', Buffer.from(JSON.stringify(body)).toString('base64url'), 'sig'].join('.');
}

function post(headers: Record<string, string>) {
    return POST(new Request('http://localhost/api/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }));
}

async function connect() {
    const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost/api/mcp'), {
        requestInit: { headers: { Authorization: `Bearer ${token()}` } },
        fetch: (url, init) => {
            const request = new Request(url, init);
            return request.method === 'POST' ? POST(request) : GET(request);
        },
    }));
    return client;
}

async function call(name: string, args: Row = {}) {
    const client = await connect();
    const result = await client.callTool({ name, arguments: args });
    await client.close();
    const text = (result.content as { text: string }[])[0].text;
    return { failed: result.isError === true, text, data: result.structuredContent as Record<string, never> & Row };
}

const agency = () => state.tables.agencies[0];
const month = (offset: number, day = 10) => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, day, 12)).toISOString();
};

beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://project.supabase.test');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.test');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test');
    vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_MONTHLY', 'price_starter');
    vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_AGENCY_MONTHLY', 'price_agency');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    state.writes.length = 0;
    state.limitKeys.length = 0;
    state.allowed = true;
    state.signIn = () => Response.json({ sub: USER });
    state.provider = (url) => { throw new Error(`Unexpected request: ${url}`); };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === `${ISSUER}/oauth/userinfo` ? state.signIn() : state.provider(url))));
    state.builder = {
        type: 'result',
        data: { message: 'Done', updates: { name: 'Dental desk', systemPrompt: 'You answer calls for a dentist.', firstMessage: 'Hi!', voiceCharacteristics: { gender: 'female' } } },
    };
    for (const f of Object.values(retell)) f.mockClear();
    retell.getRetellAgent.mockResolvedValue({ agent_id: 'agent_ext', voice_id: 'v-old', language: 'en-US', response_engine: { type: 'retell-llm', llm_id: 'llm_1' } });
    retell.getRetellLLM.mockResolvedValue({ llm_id: 'llm_1', model: 'tell-1', general_prompt: 'Old prompt', begin_message: 'Old greeting' });
    retell.publishRetellAgent.mockResolvedValue(undefined);

    const callRow = (id: string, agentId: string, clientId: string, agencyId: string, started: string): Row => ({
        id, agent_id: agentId, client_id: clientId, status: 'completed', direction: 'inbound', started_at: started,
        duration_seconds: 120, cost_cents: 50, sentiment: 'positive', summary: 'Booked a visit', transcript: 'secret words',
        ai_analysis: { call_outcome: 'appointment_booked' }, agents: { name: 'Desk', agency_id: agencyId },
    });
    state.tables = {
        agencies: [
            { id: AGENCY, name: 'Mine', subscription_price_id: 'price_agency', subscription_status: 'active', plan_type: 'self_service', retell_api_key: 'key_agency_secret' },
            { id: OTHER_AGENCY, name: 'Theirs' },
        ],
        profiles: [{ id: USER, agency_id: AGENCY, role: 'agency_admin' }],
        clients: [
            { id: CLIENT, agency_id: AGENCY, name: 'Bright Dental', email: 'd@x.test', is_active: true, retell_api_key: null, vapi_api_key: 'key_client_secret' },
            { id: OTHER_CLIENT, agency_id: OTHER_AGENCY, name: 'Not yours', email: 'n@x.test' },
        ],
        agents: [
            { id: AGENT, agency_id: AGENCY, client_id: CLIENT, name: 'Desk', provider: 'retell', external_id: 'agent_ext', is_active: true, config: { live_booking: { enabled: true, calendar: 'google', timezone: 'UTC', secret: 'booking_secret' } } },
            { id: OTHER_AGENT, agency_id: OTHER_AGENCY, client_id: OTHER_CLIENT, name: 'Theirs', provider: 'retell', external_id: 'x', config: {} },
        ],
        calls: [
            callRow(CALL, AGENT, CLIENT, AGENCY, new Date().toISOString()),
            callRow(uuid(20), AGENT, CLIENT, AGENCY, month(-1)),
            callRow(uuid(21), AGENT, CLIENT, AGENCY, month(-1, 11)),
            callRow(OTHER_CALL, OTHER_AGENT, OTHER_CLIENT, OTHER_AGENCY, new Date().toISOString()),
        ],
        phone_numbers: [{ id: NUMBER, agency_id: AGENCY, status: 'active', phone_number: '+14155550100', inbound_agent_id: AGENT, outbound_agent_id: AGENT }],
        call_campaigns: [], scheduled_calls: [], custom_kpis: [],
        do_not_call_numbers: [{ agency_id: AGENCY, phone: '+14155550103' }],
    } satisfies Tables;
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('sign-in', () => {
    it('tells an assistant without a token where to sign in', async () => {
        const res = await post({});
        expect(res.status).toBe(401);
        expect(res.headers.get('WWW-Authenticate')).toContain('resource_metadata="https://app.test/.well-known/oauth-protected-resource/api/mcp"');
    });

    it('publishes the sign-in server at both addresses and nowhere else', async () => {
        const get = (path?: string[]) => getMetadata(new Request('http://localhost'), { params: Promise.resolve({ path }) });
        for (const path of [undefined, ['api', 'mcp']]) {
            expect(await (await get(path)).json()).toMatchObject({ resource: 'https://app.test/api/mcp', authorization_servers: [ISSUER] });
        }
        expect((await get(['api', 'other'])).status).toBe(404);
    });

    it.each([
        ['a dashboard session', { client_id: undefined }],
        ['another project', { iss: 'https://evil.test/auth/v1' }],
        ['a different user', { sub: uuid(99) }],
        ['no expiry', { exp: undefined }],
        ['no email', { email: undefined }],
        ['an expired token', { exp: 1000 }],
    ])('refuses %s', async (_name, claims) => {
        expect((await post({ Authorization: `Bearer ${token(claims)}` })).status).toBe(401);
    });

    it('refuses an assistant that was disconnected', async () => {
        state.signIn = () => Response.json({ error_code: 'session_not_found' }, { status: 403 });
        expect((await post({ Authorization: `Bearer ${token()}` })).status).toBe(401);
    });

    it.each([503, 429])('does not ask people to sign in again when Supabase answers %s', async (status) => {
        state.signIn = () => new Response('', { status });
        expect((await post({ Authorization: `Bearer ${token()}` })).status).toBe(500);
    });

    it('limits each user', async () => {
        state.allowed = false;
        expect((await post({ Authorization: `Bearer ${token()}` })).status).toBe(429);
        expect(state.limitKeys).toEqual([`mcp:user:${USER}`]);
    });

    it('refuses client portal logins', async () => {
        state.tables.profiles[0].role = 'client_admin';
        const { failed, text } = await call('list_clients');
        expect(failed).toBe(true);
        expect(text).toContain('agency accounts');
    });

    it('refuses inactive accounts without a sales message', async () => {
        agency().subscription_status = 'canceled';
        const { failed, text } = await call('list_agents');
        expect(failed).toBe(true);
        expect(text).not.toMatch(/upgrade|subscri|plan|billing/i);
    });
});

describe('tool list', () => {
    it('has the 13 tools, each with a title and explicit hints', async () => {
        const client = await connect();
        const { tools } = await client.listTools();
        await client.close();
        const reads = ['get_agent', 'get_analytics', 'get_call', 'get_client_report', 'list_agents', 'list_calls', 'list_campaigns', 'list_clients', 'list_phone_numbers'];
        const writes = ['create_client', 'draft_agent', 'draft_campaign', 'update_agent'];
        expect(tools.map((t) => t.name).sort()).toEqual([...reads, ...writes].sort());
        // The public help page lists the same tools
        expect(TOOL_GUIDE.reads.map((t) => t.name).sort()).toEqual(reads);
        expect(TOOL_GUIDE.writes.map((t) => t.name).sort()).toEqual(writes);
        for (const tool of tools) {
            expect(tool.title).toBeTruthy();
            expect(tool.annotations).toMatchObject({
                readOnlyHint: reads.includes(tool.name),
                destructiveHint: tool.name === 'update_agent',
                openWorldHint: ['draft_agent', 'update_agent'].includes(tool.name),
            });
        }
    });
});

describe('reading', () => {
    it('list_clients counts this month and never returns keys', async () => {
        const { data, text } = await call('list_clients');
        expect(data).toMatchObject({ total: 1, clients: [{ name: 'Bright Dental', agents: 1, calls_this_month: 1, minutes_this_month: 2 }] });
        expect(text).not.toContain('secret');
        expect(text).not.toContain('api_key');
    });

    it('get_client_report covers last month, or the month asked for', async () => {
        const { data } = await call('get_client_report', { client_id: CLIENT });
        expect(data).toMatchObject({ month_still_running: false, stats: { totalCalls: 2, totalMinutes: 4 } });
        const current = await call('get_client_report', { client_id: CLIENT, month: new Date().toISOString().slice(0, 7) });
        expect(current.data).toMatchObject({ month_still_running: true, stats: { totalCalls: 1 } });
        expect((await call('get_client_report', { client_id: CLIENT, month: '2099-01' })).failed).toBe(true);
    });

    it('list_agents and list_phone_numbers show only this agency', async () => {
        expect((await call('list_agents', { provider: 'retell' })).data).toMatchObject({ total: 1, agents: [{ name: 'Desk', client_name: 'Bright Dental' }] });
        expect((await call('list_phone_numbers')).data).toMatchObject({ total: 1, phone_numbers: [{ phone_number: '+14155550100' }] });
    });

    it('get_agent returns the live setup without the booking secret', async () => {
        const { data, text } = await call('get_agent', { agent_id: AGENT });
        expect(data).toMatchObject({
            prompt: 'Old prompt', greeting: 'Old greeting', voice_id: 'v-old',
            phone_numbers: [{ phone_number: '+14155550100', answers_calls: true, makes_calls: true }],
            live_booking: { enabled: true, calendar: 'google' },
        });
        expect(text).not.toContain('secret');
    });

    it('get_agent still answers when the provider does not', async () => {
        retell.getRetellAgent.mockRejectedValue(new Error('down'));
        const { failed, data } = await call('get_agent', { agent_id: AGENT });
        expect(failed).toBe(false);
        expect(data).toMatchObject({ name: 'Desk', note: expect.stringContaining('retell') });
    });

    it('list_calls filters by date and leaves transcripts out', async () => {
        const all = await call('list_calls', { client_id: CLIENT });
        expect(all.data.total).toBe(3);
        expect(all.text).not.toContain('secret words');
        const today = new Date().toISOString().slice(0, 10);
        expect((await call('list_calls', { start_date: today, end_date: today })).data).toMatchObject({ total: 1, calls: [{ id: CALL, agent_name: 'Desk' }] });
    });

    it('get_call returns the transcript and outcome', async () => {
        expect((await call('get_call', { call_id: CALL })).data).toMatchObject({ transcript: 'secret words', outcome: 'appointment_booked', transcript_cut_short: false });
    });

    it('get_analytics totals the period', async () => {
        const { data } = await call('get_analytics', { days: 90 });
        expect(data).toMatchObject({ total_calls: 3, total_minutes: 6, total_cost: 1.5, success_rate: 100 });
        const day = month(-1).slice(0, 10);
        expect((await call('get_analytics', { start_date: day, end_date: day })).data).toMatchObject({ total_calls: 1, calls_by_day: [{ date: day, count: 1 }] });
        expect((await call('get_analytics', { days: 7, end_date: day })).failed).toBe(true);
    });

    it.each([
        ['get_call', { call_id: OTHER_CALL }],
        ['get_agent', { agent_id: OTHER_AGENT }],
        ['get_client_report', { client_id: OTHER_CLIENT }],
        ['list_calls', { client_id: OTHER_CLIENT }],
        ['list_calls', { agent_id: OTHER_AGENT }],
        ['get_analytics', { client_id: OTHER_CLIENT }],
        ['update_agent', { agent_id: OTHER_AGENT, prompt: 'Mine now' }],
        ['draft_agent', { client_id: OTHER_CLIENT, description: 'An agent for a dentist' }],
    ])("%s cannot reach another agency's data", async (name, args) => {
        const { failed, text } = await call(name, args);
        expect(failed).toBe(true);
        expect(text).toMatch(/^No (client|agent|call) has that ID\.$/);
        expect(state.writes).toEqual([]);
    });
});

describe('changing', () => {
    it('draft_agent saves an inactive agent that is never published', async () => {
        const urls: string[] = [];
        state.provider = (url) => {
            urls.push(url);
            if (url.endsWith('/list-voices')) return Response.json([{ voice_id: 'v-m', voice_name: 'Max', gender: 'male' }, { voice_id: 'v-f', voice_name: 'Ana', gender: 'female' }]);
            if (url.endsWith('/create-retell-llm')) return Response.json({ llm_id: 'llm_new' });
            if (url.endsWith('/create-agent')) return Response.json({ agent_id: 'agent_new' });
            throw new Error(`Unexpected request: ${url}`);
        };
        const { data, text } = await call('draft_agent', { client_id: CLIENT, description: 'Answer calls for a dentist' });
        expect(data).toMatchObject({ name: 'Dental desk', is_active: false, voice: { id: 'v-f' }, client: { name: 'Bright Dental' } });
        expect(retell.publishRetellAgent).not.toHaveBeenCalled();
        expect(urls).toHaveLength(3);
        expect(state.writes).toMatchObject([{ table: 'agents', op: 'insert', rows: [{ agency_id: AGENCY, client_id: CLIENT, is_active: false, external_id: 'agent_new' }] }]);
        expect(state.limitKeys).toContain(`agent-builder:daily:${AGENCY}`);
        expect(text).not.toContain('secret');
    });

    it('draft_agent passes on what the builder still needs', async () => {
        state.builder = { type: 'result', data: { message: 'What does the business do?' } };
        const { failed, text } = await call('draft_agent', { description: 'Make me an agent' });
        expect(failed).toBe(true);
        expect(text).toContain('What does the business do?');
    });

    it('update_agent changes the greeting on Retell and returns the old one', async () => {
        const { data } = await call('update_agent', { agent_id: AGENT, greeting: 'New greeting' });
        expect(retell.updateRetellLLM).toHaveBeenCalledWith('key_agency_secret', 'llm_1', { begin_message: 'New greeting' });
        expect(retell.publishRetellAgent).toHaveBeenCalledTimes(1);
        expect(data).toMatchObject({ changed: ['greeting'], previous: { greeting: 'Old greeting' }, applied_to_calls: true });
    });

    it('update_agent says when the change did not reach calls', async () => {
        retell.publishRetellAgent.mockRejectedValue(new Error('no'));
        expect((await call('update_agent', { agent_id: AGENT, prompt: 'New prompt' })).data).toMatchObject({ applied_to_calls: false });
    });

    it('update_agent names real voices when the one asked for does not exist', async () => {
        state.provider = () => Response.json([{ voice_id: 'v-f', voice_name: 'Ana', gender: 'female' }]);
        const { failed, text } = await call('update_agent', { agent_id: AGENT, voice: 'Zed' });
        expect(failed).toBe(true);
        expect(text).toContain('Ana (female, ID v-f)');
        expect(retell.updateRetellAgent).not.toHaveBeenCalled();
    });

    it('update_agent refuses prompts that live in Retell\'s flow editor', async () => {
        retell.getRetellAgent.mockResolvedValue({ agent_id: 'agent_ext', response_engine: { type: 'conversation-flow' } });
        expect((await call('update_agent', { agent_id: AGENT, prompt: 'New prompt' })).failed).toBe(true);
        expect(state.writes).toEqual([]);
    });

    it('create_client adds a client, and reports a full account without a sales message', async () => {
        expect((await call('create_client', { name: 'New Co', email: 'new@x.test' })).data).toMatchObject({ name: 'New Co' });
        expect(state.writes).toMatchObject([{ table: 'clients', op: 'insert', rows: [{ agency_id: AGENCY, name: 'New Co' }] }]);

        agency().subscription_price_id = 'price_starter';
        for (let i = 0; i < 50; i++) state.tables.clients.push({ id: uuid(100 + i), agency_id: AGENCY, name: `C${i}` });
        const { failed, text } = await call('create_client', { name: 'Too many', email: 'x@x.test' });
        expect(failed).toBe(true);
        expect(text).toMatch(/^Client limit reached/);
        expect(text).not.toMatch(/upgrade|plan/i);

        // A paying agency could buy one more, but an assistant can't agree to the charge
        Object.assign(agency(), { subscription_id: 'sub_1', subscription_status: 'active' });
        const before = state.writes.length;
        const extra = await call('create_client', { name: 'Extra', email: 'x@x.test' });
        expect(extra.failed).toBe(true);
        expect(extra.text).toMatch(/a person needs to add it/);
        expect(state.writes).toHaveLength(before);
    });

    const campaign = { name: 'Recall', agent_id: AGENT, consent_confirmed: true, contacts: [{ phone: '+14155550101' }, { phone: '+14155550101' }, { phone: '+14155550103' }] };

    it('draft_campaign saves everything paused and skips do-not-call numbers', async () => {
        const { data } = await call('draft_campaign', campaign);
        expect(data).toMatchObject({ status: 'paused', contacts: 1, skipped_duplicates: 1, skipped_do_not_call: 1 });
        expect(state.tables.call_campaigns).toMatchObject([{ status: 'paused', agency_id: AGENCY, from_number_id: NUMBER, created_by: USER }]);
        expect(state.tables.scheduled_calls).toMatchObject([{ status: 'paused', to_number: '+14155550101' }]);
    });

    it('draft_campaign needs confirmed consent and an account with campaigns', async () => {
        expect((await call('draft_campaign', { ...campaign, consent_confirmed: false }).catch(() => ({ failed: true }))).failed).toBe(true);
        agency().subscription_price_id = 'price_starter';
        const { failed, text } = await call('draft_campaign', campaign);
        expect(failed).toBe(true);
        expect(text).toBe('Outbound campaigns are not available on this BuildVoiceAI account.');
        expect(state.writes).toEqual([]);
    });
});
