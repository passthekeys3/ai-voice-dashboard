import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ProcessedCall } from './post-process';

/** Which workflows run at each point of a call, and which callers go to the CRM */
let background: Promise<unknown>[] = [];
let done: unknown[] = [];
let connected: Record<string, unknown>;

vi.mock('@vercel/functions', () => ({ waitUntil: (work: Promise<unknown>) => { background.push(work); } }));
vi.mock('@/lib/integrations/resolve', () => ({
    resolveIntegrations: async () => ({ integrations: connected, source: {} }),
    createTokenRefreshCallback: () => async () => {},
}));
vi.mock('@/lib/integrations/ghl', () => ({
    ghlConfigFor: async () => ({ apiKey: 'g', locationId: 'l' }),
    upsertContact: async (...args: unknown[]) => { done.push(['ghl contact', ...args]); },
}));
vi.mock('@/lib/integrations/hubspot', () => ({
    getValidAccessToken: async () => 'h',
    upsertContact: async (...args: unknown[]) => { done.push(['hubspot contact', ...args]); },
}));
vi.mock('./forward', () => ({
    forwardToAgentWebhook: async () => { done.push(['agent webhook']); },
    forwardToApiWebhook: async (_db: unknown, _call: unknown, event: string) => { done.push(['api webhook', event]); },
    broadcastTranscriptUpdate: async () => {},
}));
vi.mock('@/lib/workflows/executor', () => ({
    executeWorkflows: async (workflows: { id: string }[], data: { metadata: object }, ...rest: unknown[]) => {
        done.push(['workflows', workflows.map((w) => w.id), data.metadata, ...rest.slice(0, 4), Object.keys(rest[4] as object)]);
        return [{ workflow_name: 'Mine', actions_failed: 1, errors: ['no'] }];
    },
}));

const { runPostProcessingPipeline, processCallAnalyzed } = await import('./post-process');

function database(workflows: { id: string }[]) {
    return {
        from: (table: string) => {
            const filters: unknown[] = [];
            const query: Record<string, unknown> = {
                maybeSingle: async () => ({ data: { external_id: 'x1', provider: 'retell', status: 'completed', metadata: { m: 1 } } }),
                single: async () => ({ data: null }),
                then: (resolve: (v: unknown) => void) => {
                    if (table === 'workflows') done.push(['asked for workflows', ...filters]);
                    resolve({ data: table === 'workflows' ? workflows : null, error: null });
                },
            };
            for (const name of ['select', 'eq', 'in', 'or']) query[name] = (...args: unknown[]) => { filters.push([name, ...args]); return query; };
            return query;
        },
    } as unknown as SupabaseClient;
}

const call = {
    callId: 'x1', agentId: 'a1', agentName: 'Riley', agencyId: 'ag1', clientId: 'c1', provider: 'retell', status: 'completed', direction: 'inbound',
    durationSeconds: 0, costCents: 0, fromNumber: '+1555', toNumber: '+1666', metadata: { m: 1 }, isCallStarted: false, isCallEnded: false, resolvedKeySource: {},
} as unknown as ProcessedCall;
const everything = { ghl: { enabled: true }, hubspot: { enabled: true, access_token: 'h' }, slack: { enabled: true, webhook_url: 'https://slack' } };

describe('workflows after a call', () => {
    let logged: unknown[];
    beforeEach(() => {
        logged = [];
        vi.spyOn(console, 'error').mockImplementation((...args) => { logged.push(args); });
    });

    const run = async (work: (db: SupabaseClient) => unknown, { found = [{ id: 'w1' }], integrations = everything as Record<string, unknown> } = {}) => {
        [background, done, connected] = [[], [], integrations];
        await work(database(found));
        await Promise.all(background);
        return [...done, ...logged.splice(0)].map((step) => JSON.stringify(step));
    };
    const pipeline = (over: Partial<ProcessedCall>) => (db: SupabaseClient) => runPostProcessingPipeline(db, { ...call, ...over });

    it('does the same at every point', async () => {
        expect({
            'inbound starts': await run(pipeline({ isCallStarted: true })),
            'inbound starts, nothing connected or set up': await run(pipeline({ isCallStarted: true }), { found: [], integrations: {} }),
            'outbound starts': await run(pipeline({ isCallStarted: true, direction: 'outbound' })),
            'inbound ends': await run(pipeline({ isCallEnded: true })),
            'inbound ends, hidden number': await run(pipeline({ isCallEnded: true, fromNumber: undefined })),
            'outbound ends': await run(pipeline({ isCallEnded: true, direction: 'outbound' })),
            'analysis arrives': await run((db) => processCallAnalyzed(db, { id: 'a1', name: 'Riley', agency_id: 'ag1', client_id: null }, 'x1')),
            'analysis arrives, no workflows': await run((db) => processCallAnalyzed(db, { id: 'a1', name: 'Riley', agency_id: 'ag1', client_id: null }, 'x1'), { found: [] }),
        }).toMatchSnapshot();
    });
});
