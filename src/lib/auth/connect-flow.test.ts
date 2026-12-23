import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';
import { signOAuthState } from './oauth-helpers';

vi.hoisted(() => {
    for (const app of ['CALENDLY', 'GHL', 'HUBSPOT', 'SLACK', 'GOOGLE']) {
        process.env[`${app}_CLIENT_ID`] = `${app}-id`;
        process.env[`${app}_CLIENT_SECRET`] = `${app}-secret`;
        process.env[`${app}_REDIRECT_URI`] = `http://localhost/${app}`;
    }
});

let tables: Tables;
let session: { id: string; agency: { id: string } } | null;
let admin: boolean;
let locked: string | null;
let tokenReply: () => Response;
let asked: string[];
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => session, isAgencyAdmin: () => admin }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fakeSupabase(tables) }));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => locked }));
vi.mock('@/lib/integrations/token-crypto', () => ({ encryptTokens: (t: object) => ({ sealed: true, ...t }) }));
vi.mock('@/lib/integrations/ghl/uninstall', () => ({ uninstallConnectionFromGhl: async (_: unknown, config: unknown, owner: unknown) => { asked.push(`uninstall ${JSON.stringify([config, owner])}`); } }));

let saved: Record<string, unknown>;
const NOW = new Date('2026-12-23T12:00:00Z');
const APPS = [
    { path: 'calendly', key: 'calendly', env: 'CALENDLY', home: '/settings', start: () => import('@/app/api/auth/calendly/route'), callback: () => import('@/app/api/auth/calendly/callback/route') },
    { path: 'crm', key: 'ghl', env: 'GHL', home: '/settings', start: () => import('@/app/api/auth/crm/route'), callback: () => import('@/app/api/auth/crm/callback/route') },
    { path: 'hubspot', key: 'hubspot', env: 'HUBSPOT', home: '/settings', start: () => import('@/app/api/auth/hubspot/route'), callback: () => import('@/app/api/auth/hubspot/callback/route') },
    { path: 'slack', key: 'slack', env: 'SLACK', home: '/settings', start: () => import('@/app/api/auth/slack/route'), callback: () => import('@/app/api/auth/slack/callback/route') },
    { path: 'google-calendar', key: 'google_calendar', env: 'GOOGLE', home: '/integrations', start: () => import('@/app/api/auth/google-calendar/route'), callback: () => import('@/app/api/auth/google-calendar/callback/route') },
];

beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    session = { id: 'u', agency: { id: 'agency-1' } };
    admin = true;
    locked = null;
    asked = [];
    saved = Object.fromEntries(APPS.map((a) => [a.key, { access_token: 'old', refresh_token: 'old', webhook_url: 'old', trigger_config: { keep: 1 }, enabled: true }]));
    tables = {
        agencies: [{ id: 'agency-1', integrations: structuredClone(saved) }, { id: 'agency-2', integrations: structuredClone(saved) }],
        clients: [
            { id: 'client-1', agency_id: 'agency-1', integrations: structuredClone(saved) },
            { id: 'client-2', agency_id: 'agency-2', integrations: structuredClone(saved) },
        ],
    };
    tokenReply = () => Response.json({ ok: true, access_token: 'new', refresh_token: 'new-refresh', expires_in: 7200, locationId: 'loc', team: { name: 'Team' }, incoming_webhook: { url: 'hook', channel_id: 'C1', channel: '#calls' } });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        asked.push(`${url} ${init.body ?? ''}`.replace(/code_verifier=[^&]+/, 'code_verifier=V'));
        return url.endsWith('/users/me') ? Response.json({ resource: { uri: 'me', current_organization: 'org' } }) : tokenReply();
    }));
});

describe.each(APPS)('connecting $path', ({ path, key, env, home, ...route }) => {
    const describeReply = async (res: Response) => {
        const to = res.headers.get('location');
        const reply = to ? `${res.status} ${decodeURIComponent(to).replace(/state=[^&]+/, 'state=S').replace(/code_challenge=[^&]+/, 'code_challenge=C')}` : `${res.status} ${JSON.stringify(await res.json())}`;
        return reply.replace('http://localhost', '');
    };
    const start = async (query = '') => describeReply(await (await route.start()).GET(new NextRequest(`http://localhost/api/auth/${path}${query}`)));
    const finish = async (query: string) => describeReply(await (await route.callback()).GET(new NextRequest(`http://localhost/api/auth/${path}/callback?${query}`, { headers: { cookie: 'calendly_code_verifier=v' } })));
    const state = (agencyId = 'agency-1', clientId?: string) => encodeURIComponent(signOAuthState({ agencyId, clientId }, `${env}-secret`));

    it('records every outcome', async () => {
        const log: Record<string, unknown> = {};
        const integrations = (table: string, i: number) => {
            const { [key]: own, ...others } = structuredClone(tables[table][i].integrations as Record<string, unknown>);
            const { [key]: _, ...before } = saved;
            expect(others).toEqual(before);
            return own;
        };
        log.start = await start();
        log.startForClient = await start('?clientId=client-1');
        log.startOtherAgencyClient = await start('?clientId=client-2');
        locked = 'Upgrade'; log.startLocked = await start(); locked = null;
        admin = false; log.startNotAdmin = await start(); admin = true;
        session = null; log.startSignedOut = await start(); session = { id: 'u', agency: { id: 'agency-1' } };

        log.denied = await finish('error=access_denied');
        log.noCode = await finish(`state=${state()}`);
        log.badState = await finish('code=c&state=bad');
        log.wrongSecret = await finish(`code=c&state=${encodeURIComponent(signOAuthState({ agencyId: 'agency-1' }, 'other'))}`);
        const old = state(); vi.setSystemTime(NOW.getTime() + 6 * 60_000); log.expired = await finish(`code=c&state=${old}`); vi.setSystemTime(NOW);
        session = null; log.signedOut = await finish(`code=c&state=${state()}`); session = { id: 'u', agency: { id: 'agency-1' } };
        admin = false; log.notAdmin = await finish(`code=c&state=${state()}`); admin = true;
        log.otherAgency = await finish(`code=c&state=${state('agency-2')}`);
        locked = 'Upgrade'; log.locked = await finish(`code=c&state=${state()}`); locked = null;
        expect(tables.agencies.map((a) => (a.integrations as Record<string, { access_token: string }>)[key].access_token)).toEqual(['old', 'old']);
        const good = tokenReply;
        tokenReply = () => new Response('no', { status: 400 }); log.refused = await finish(`code=c&state=${state()}`);
        tokenReply = () => Response.json({ ok: false, error: 'bad code' }); log.incomplete = await finish(`code=c&state=${state()}`);
        tokenReply = good;
        asked = [];
        log.connected = await finish(`code=c&state=${state()}`);
        log.asked = asked; asked = [];
        log.saved = integrations('agencies', 0);
        if (home === '/settings') {
            log.connectedClient = await finish(`code=c&state=${state('agency-1', 'client-1')}`);
            log.savedClient = integrations('clients', 0);
            asked = [];
            log.disconnectClient = await start('?action=disconnect&clientId=client-1');
            log.disconnectOther = await start('?action=disconnect&clientId=client-2');
            log.afterClient = integrations('clients', 0);
        }
        locked = 'Upgrade'; log.disconnect = await start('?action=disconnect');
        log.after = integrations('agencies', 0);
        log.asked2 = asked;
        log.untouched = [integrations('agencies', 1), integrations('clients', 1)];
        expect(log).toMatchSnapshot();
    });
});
