import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ensureAgentWebhookConfig, hasRequiredWebhookEvents, REQUIRED_WEBHOOK_EVENTS, type RetellAgent } from './retell';

const seen: { method: string; path: string; body?: unknown }[] = [];

beforeEach(() => {
    seen.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
        seen.push({ method: init.method ?? 'GET', path: url.pathname, body });
        const resBody = url.pathname.startsWith('/get-agent/') ? { agent_id: 'agent_1', version: 4, is_published: false } : { agent_id: 'agent_1' };
        return new Response(JSON.stringify(resBody), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function agent(over: Partial<RetellAgent> = {}): RetellAgent {
    return {
        agent_id: 'agent_1', agent_name: 'Front desk', voice_id: '11labs-Adrian',
        version: 3, created_at: '', last_modification_timestamp: 0, ...over,
    } as RetellAgent;
}

describe('hasRequiredWebhookEvents', () => {
    it('is true only when every required event is present', () => {
        expect(hasRequiredWebhookEvents({ webhook_events: [...REQUIRED_WEBHOOK_EVENTS, 'extra'] })).toBe(true);
        expect(hasRequiredWebhookEvents({ webhook_events: ['call_started'] })).toBe(false);
        expect(hasRequiredWebhookEvents({})).toBe(false);
    });
});

describe('ensureAgentWebhookConfig', () => {
    it('makes no Retell call when the agent already has the events (no new version)', async () => {
        const changed = await ensureAgentWebhookConfig('key', agent({ webhook_events: [...REQUIRED_WEBHOOK_EVENTS], is_published: true }));
        expect(changed).toBe(false);
        expect(seen).toEqual([]);
    });

    it('running sync twice publishes at most once', async () => {
        const a = agent({ webhook_events: ['call_started'], is_published: true });
        await ensureAgentWebhookConfig('key', a);
        const after = agent({ webhook_events: [...REQUIRED_WEBHOOK_EVENTS], is_published: true });
        await ensureAgentWebhookConfig('key', after);
        expect(seen.filter(c => c.path.startsWith('/publish-agent-version/'))).toHaveLength(1);
    });

    it('adds missing events, keeps the agency\'s own, and publishes when the latest version was published', async () => {
        const changed = await ensureAgentWebhookConfig('key', agent({ webhook_events: ['call_started', 'custom_event'], is_published: true }));
        expect(changed).toBe(true);
        // A published version is read-only on Retell, so a draft comes first
        expect(seen.map(c => `${c.method} ${c.path}`)).toEqual([
            'POST /create-agent-version/agent_1', 'PATCH /update-agent/agent_1', 'GET /get-agent/agent_1', 'POST /publish-agent-version/agent_1',
        ]);
        expect(seen[0].body).toEqual({ base_version: 3 });
        const sent = (seen[1].body as { webhook_events: string[] }).webhook_events;
        expect(sent).toContain('custom_event');
        for (const e of REQUIRED_WEBHOOK_EVENTS) expect(sent).toContain(e);
    });

    it('never publishes an unpublished draft', async () => {
        const changed = await ensureAgentWebhookConfig('key', agent({ webhook_events: [], is_published: false }));
        expect(changed).toBe(true);
        expect(seen.map(c => `${c.method} ${c.path}`)).toEqual(['PATCH /update-agent/agent_1']);
    });
});
