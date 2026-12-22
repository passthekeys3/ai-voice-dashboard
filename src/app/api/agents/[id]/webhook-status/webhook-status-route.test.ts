import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { REQUIRED_WEBHOOK_EVENTS, getRetellAgent } from '@/lib/providers/retell';

vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ agency: { id: 'ag1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/supabase/server', () => {
    const query = {
        select: () => query,
        eq: () => query,
        single: async () => ({
            data: { external_id: 'a1', provider: 'retell', name: 'A', client_id: null, retell_api_key: 'k' },
        }),
    };
    return { createClient: async () => ({ from: () => query }) };
});
vi.mock('@/lib/providers/retell-pool', () => ({ getPoolKey: async () => null }));

import { GET } from './route';

let urls: string[];
let summaries: { version: number; is_published: boolean }[];
let config: Record<string, unknown>;

beforeEach(() => {
    urls = [];
    summaries = [];
    config = { webhook_events: REQUIRED_WEBHOOK_EVENTS, webhook_url: 'https://x.test/hook' };
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
        const url = new URL(input);
        urls.push(url.pathname + url.search);
        const body = url.pathname.startsWith('/list-agent-versions/') ? { items: summaries } : config;
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
});
afterEach(() => vi.unstubAllGlobals());

async function status() {
    const id = '00000000-0000-4000-8000-000000000000';
    const res = await GET(new NextRequest('http://localhost/x'), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    return res.json();
}

describe('getRetellAgent version', () => {
    it('sends ?version only when given', async () => {
        await getRetellAgent('k', 'a1');
        await getRetellAgent('k', 'a1', 0);
        await getRetellAgent('k', 'a1', 'latest_published');
        expect(urls).toEqual(['/get-agent/a1', '/get-agent/a1?version=0', '/get-agent/a1?version=latest_published']);
    });
});

describe('GET /api/agents/[id]/webhook-status', () => {
    it('reads the full config of the highest published and draft versions', async () => {
        summaries = [
            { version: 1, is_published: true },
            { version: 4, is_published: false },
            { version: 3, is_published: true },
            { version: 2, is_published: false },
        ];
        const body = await status();
        expect(body.diagnosis).toBe('OK — published version has correct webhook config');
        expect(body.published_version).toMatchObject({ version: 3, has_transcript_updated: true });
        expect(body.draft_version).toMatchObject({ version: 4 });
        expect(urls.slice(1).sort()).toEqual(['/get-agent/a1?version=3', '/get-agent/a1?version=4']);
    });

    it('ignores a draft older than the published version', async () => {
        summaries = [{ version: 2, is_published: true }, { version: 1, is_published: false }];
        expect((await status()).draft_version).toBeNull();
        expect(urls).toHaveLength(2);
    });

    it('does not tell the user to Sync for a missing webhook_url', async () => {
        summaries = [{ version: 0, is_published: true }];
        config = { webhook_events: REQUIRED_WEBHOOK_EVENTS };
        const { diagnosis } = await status();
        expect(diagnosis).toContain('account-level webhook');
        expect(diagnosis).not.toContain('Sync');
    });
});
