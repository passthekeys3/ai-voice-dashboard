import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Row, type Tables } from '@/lib/mcp/fake-supabase';
import { ListedAgents, syncedConfig } from './sync';

vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null, ensureWorkspace: async () => ({ assigned: false }) }));
vi.mock('@/lib/retry', () => ({ fetchWithRetry: (url: string, init: RequestInit) => fetch(url, init) }));

let tables: Tables;
let answer: (key: string, id: string) => number;
const asked: string[] = [];

const agent = (id: string, more: Row = {}): Row => ({
    id, name: id, agency_id: 'agency-1', client_id: null, provider: 'retell', external_id: `ext_${id}`,
    webhook_url: null, widget_enabled: false, config: { voice_id: 'v' }, ...more,
});
const names = () => tables.agents.map((a) => a.id);
const sync = async (ids: string[], { failed = false } = {}) => {
    const listed = new ListedAgents();
    listed.add('retell', ids.map((id) => `ext_${id}`));
    if (failed) listed.fail('retell');
    return listed.handleDeleted(fakeSupabase(tables) as never, 'agency-1');
};

beforeEach(() => {
    vi.stubEnv('PLATFORM_RETELL_API_KEY', '');
    asked.length = 0;
    answer = () => 404;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
        const id = String(input).split('/get-agent/')[1];
        asked.push(id);
        const status = answer(new Headers(init.headers).get('Authorization')!, id);
        return Response.json({ agent_id: id }, { status });
    }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    tables = {
        agencies: [{ id: 'agency-1', plan_type: 'self_service', retell_api_key: 'agency-key', vapi_api_key: null }],
        clients: [
            { id: 'own-key', agency_id: 'agency-1', retell_api_key: 'client-key' },
            { id: 'no-key', agency_id: 'agency-1', retell_api_key: null },
        ],
        agents: [agent('here'), agent('gone')],
    };
});

describe('agents deleted at the provider', () => {
    it('are removed when nothing is attached to them', async () => {
        expect(await sync(['here'])).toEqual({ removed: ['gone'], kept: [] });
        expect(names()).toEqual(['here']);
        expect(asked).toEqual(['ext_gone']);
    });

    it('are removed when a client\'s own workspace is now empty', async () => {
        tables.agents = [agent('here'), agent('gone', { client_id: 'own-key' })];
        answer = (key) => (key === 'Bearer client-key' ? 404 : 200);
        expect((await sync(['here'])).removed).toEqual(['gone']);
    });

    it.each(['calls', 'workflows', 'call_campaigns', 'scheduled_calls', 'experiments', 'test_suites', 'test_runs', 'api_trigger_log'])('are kept and marked when they have %s', async (table) => {
        tables[table] = [{ id: 'row', agent_id: 'gone' }];
        expect(await sync(['here'])).toEqual({ removed: [], kept: ['gone'] });
        expect(names()).toContain('gone');
        expect((tables.agents[1].config as Row).deleted_at_provider).toBeTruthy();
        // The next sync says nothing new
        expect(await sync(['here'])).toEqual({ removed: [], kept: [] });
    });

    it.each([
        ['a phone number', () => { tables.phone_numbers = [{ id: 'n', inbound_agent_id: 'gone', status: 'active' }]; }],
        ['a webhook', () => { tables.agents[1].webhook_url = 'https://hook.test'; }],
        ['the widget', () => { tables.agents[1].widget_enabled = true; }],
        ['live booking', () => { tables.agents[1].config = { live_booking: { enabled: true } }; }],
        ['a client picked by hand', () => { tables.agents[1].client_id = 'no-key'; }],
    ])('are kept when they have %s', async (_what, setUp) => {
        setUp();
        expect((await sync(['here'])).kept).toEqual(['gone']);
    });
});

describe('agents that are not deleted', () => {
    it.each([
        ['the provider still has them', 200], ['the key is wrong', 401], ['the provider is down', 500], ['we are rate limited', 429],
    ])('are left alone when %s', async (_why, status) => {
        answer = () => status;
        expect(await sync(['here'])).toEqual({ removed: [], kept: [] });
        expect(names()).toEqual(['here', 'gone']);
        expect(tables.agents[1].config).toEqual({ voice_id: 'v' });
    });

    it('are left alone when any workspace could not be read, or the provider was not synced', async () => {
        await sync(['here'], { failed: true });
        await new ListedAgents().handleDeleted(fakeSupabase(tables) as never, 'agency-1');
        expect(names()).toEqual(['here', 'gone']);
        expect(asked).toEqual([]);
    });

    it('are left alone when we gave them out, or they belong to another agency', async () => {
        tables.agents = [agent('ours', { config: { key_source: 'platform' } }), agent('theirs', { agency_id: 'agency-2' })];
        await sync([]);
        expect(names()).toEqual(['ours', 'theirs']);
    });
});

describe('settings after a sync', () => {
    it('keep what only we store, take the rest from the provider, and lose the deleted mark', () => {
        const saved = { voice_id: 'old', prompt: 'old', live_booking: { enabled: true }, knowledge_base_id: 'kb', deleted_at_provider: '2026-12-22' };
        expect(syncedConfig({ voice_id: 'new' }, saved)).toEqual({ voice_id: 'new', live_booking: { enabled: true }, knowledge_base_id: 'kb' });
        expect(syncedConfig({ voice_id: 'new' }, null)).toEqual({ voice_id: 'new' });
    });
});
