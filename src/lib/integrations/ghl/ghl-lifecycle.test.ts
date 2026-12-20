import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { GHL_DEFAULT_SCOPES, getGhlScopes } from './scopes';
import {
    verifyGhlWebhookSignature,
    fetchGhlVerificationKey,
    clearGhlKeyCache,
    GHL_STATIC_PUBLIC_KEYS,
} from './webhook-signature';
import {
    getGhlAppId,
    uninstallGhlApp,
    clearGhlOAuth,
    uninstallConnectionFromGhl,
    clearConnectionsForLocation,
} from './uninstall';

// ── helpers ─────────────────────────────────────────────────────────────────

function keyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return {
        publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
        sign: (body: string) => crypto.sign(null, Buffer.from(body, 'utf8'), privateKey).toString('base64'),
    };
}

const KID = 'Xw3n1f8QeVZb2K0d'; // 16 chars

function keyResponse(publicKey: string, ok = true) {
    return {
        ok,
        status: ok ? 200 : 404,
        json: async () => ({ kid: KID, algorithm: 'Ed25519', publicKey }),
    } as unknown as Response;
}

/** Fake supabase: per-table rows, records updates. */
function fakeSupabase(tables: Record<string, { id: string; integrations: Record<string, unknown> | null }[]>) {
    const updates: { table: string; id: string; payload: Record<string, unknown> }[] = [];
    const filters: { table: string; column: string; value: unknown }[] = [];
    const client = {
        from(table: string) {
            let mode: 'select' | 'update' = 'select';
            let payload: Record<string, unknown> = {};
            const chain: Record<string, unknown> = {
                select: () => chain,
                filter: (column: string, _op: string, value: unknown) => {
                    filters.push({ table, column, value });
                    return chain;
                },
                update: (p: Record<string, unknown>) => {
                    mode = 'update';
                    payload = p;
                    return chain;
                },
                eq: (_c: string, id: string) => {
                    updates.push({ table, id, payload });
                    return Promise.resolve({ error: null });
                },
                then: (resolve: (v: unknown) => unknown) =>
                    Promise.resolve({ data: mode === 'select' ? tables[table] ?? [] : null, error: null }).then(resolve),
            };
            return chain;
        },
    };
    return { client: client as unknown as SupabaseClient, updates, filters };
}

// ── scopes ──────────────────────────────────────────────────────────────────

describe('GHL scopes', () => {
    it('requests only what the integration uses', () => {
        const scopes = getGhlScopes({});
        expect(scopes.split(' ').sort()).toEqual([...GHL_DEFAULT_SCOPES].sort());
        for (const unused of ['conversations', 'users.readonly', 'workflows', 'locations', 'customValues', 'customFields', 'tags', 'calendars.write']) {
            expect(scopes).not.toContain(unused);
        }
        for (const needed of ['contacts.readonly', 'contacts.write', 'calendars.readonly', 'calendars/events.write', 'opportunities.write', 'oauth.write']) {
            expect(scopes.split(' ')).toContain(needed);
        }
    });

    it('can be overridden with GHL_SCOPES (space or comma separated)', () => {
        expect(getGhlScopes({ GHL_SCOPES: 'contacts.readonly, contacts.write' })).toBe('contacts.readonly contacts.write');
        expect(getGhlScopes({ GHL_SCOPES: '  ' })).toBe(GHL_DEFAULT_SCOPES.join(' '));
    });
});

// ── webhook signature ───────────────────────────────────────────────────────

describe('verifyGhlWebhookSignature', () => {
    beforeEach(() => clearGhlKeyCache());

    const body = JSON.stringify({ type: 'UNINSTALL', appId: 'app1', locationId: 'loc1' });

    it('accepts a signature from either static key (rotation window)', async () => {
        const a = keyPair();
        const b = keyPair();
        const staticKeys = [a.publicPem, b.publicPem];
        expect(await verifyGhlWebhookSignature(body, a.sign(body), null, { staticKeys })).toBe(true);
        expect(await verifyGhlWebhookSignature(body, b.sign(body), null, { staticKeys })).toBe(true);
    });

    it('rejects a bad, tampered or unknown-key signature', async () => {
        const a = keyPair();
        const stranger = keyPair();
        const staticKeys = [a.publicPem];
        expect(await verifyGhlWebhookSignature(body, stranger.sign(body), null, { staticKeys })).toBe(false);
        expect(await verifyGhlWebhookSignature(body + ' ', a.sign(body), null, { staticKeys })).toBe(false);
        expect(await verifyGhlWebhookSignature(body, 'not-base64!!', null, { staticKeys })).toBe(false);
        expect(await verifyGhlWebhookSignature(body, '', null, { staticKeys })).toBe(false);
    });

    it('verifies against the key looked up by kid even when static keys do not match', async () => {
        const rotated = keyPair();
        const fetchImpl = vi.fn(async () => keyResponse(rotated.publicPem)) as unknown as typeof fetch;
        const ok = await verifyGhlWebhookSignature(body, rotated.sign(body), KID, { fetchImpl, staticKeys: [] });
        expect(ok).toBe(true);
        expect(fetchImpl).toHaveBeenCalledWith(
            `https://services.leadconnectorhq.com/marketplace/webhook/verification-key/${KID}`,
            expect.anything(),
        );
    });

    it('caches keys by kid', async () => {
        const rotated = keyPair();
        const fetchImpl = vi.fn(async () => keyResponse(rotated.publicPem)) as unknown as typeof fetch;
        await verifyGhlWebhookSignature(body, rotated.sign(body), KID, { fetchImpl, staticKeys: [] });
        await verifyGhlWebhookSignature(body, rotated.sign(body), KID, { fetchImpl, staticKeys: [] });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it('falls back to static keys when the key lookup fails', async () => {
        const a = keyPair();
        const fetchImpl = vi.fn(async () => { throw new Error('network'); }) as unknown as typeof fetch;
        expect(await verifyGhlWebhookSignature(body, a.sign(body), KID, { fetchImpl, staticKeys: [a.publicPem] })).toBe(true);
        const notOk = vi.fn(async () => keyResponse('', false)) as unknown as typeof fetch;
        expect(await verifyGhlWebhookSignature(body, a.sign(body), KID, { fetchImpl: notOk, staticKeys: [a.publicPem] })).toBe(true);
    });

    it('never fetches for a malformed kid (no path injection)', async () => {
        const fetchImpl = vi.fn() as unknown as typeof fetch;
        for (const kid of ['../../etc', 'short', 'has space in it!!', `${KID}/extra`]) {
            expect(await fetchGhlVerificationKey(kid, fetchImpl)).toBeNull();
        }
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('ignores a looked-up key that is not Ed25519', async () => {
        const fetchImpl = vi.fn(async () => ({
            ok: true, status: 200,
            json: async () => ({ kid: KID, algorithm: 'RSA', publicKey: 'x' }),
        } as unknown as Response)) as unknown as typeof fetch;
        expect(await fetchGhlVerificationKey(KID, fetchImpl)).toBeNull();
    });

    it('ships both published keys as valid Ed25519 public keys', () => {
        expect(GHL_STATIC_PUBLIC_KEYS).toHaveLength(2);
        for (const pem of GHL_STATIC_PUBLIC_KEYS) {
            const key = crypto.createPublicKey(pem);
            expect(key.asymmetricKeyType).toBe('ed25519');
        }
    });
});

// ── uninstall api ───────────────────────────────────────────────────────────

describe('getGhlAppId', () => {
    it('derives the app id from the client id, with an explicit override', () => {
        expect(getGhlAppId({ GHL_CLIENT_ID: '65abc123def-mxyz789' })).toBe('65abc123def');
        expect(getGhlAppId({ GHL_CLIENT_ID: '65abc123def-mxyz789', GHL_APP_ID: 'override' })).toBe('override');
        expect(getGhlAppId({})).toBeNull();
    });
});

describe('uninstallGhlApp', () => {
    it('sends DELETE /marketplace/app/{appId}/installations with the location', async () => {
        const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 } as Response)) as unknown as typeof fetch;
        const ok = await uninstallGhlApp({ accessToken: 'tok', locationId: 'loc1', appId: 'app1', fetchImpl });
        expect(ok).toBe(true);
        const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
        expect(url).toBe('https://services.leadconnectorhq.com/marketplace/app/app1/installations');
        expect(init.method).toBe('DELETE');
        expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
        expect(JSON.parse(init.body as string)).toEqual({ locationId: 'loc1' });
    });

    it('returns false on an error response or network failure, never throws', async () => {
        const bad = vi.fn(async () => ({ ok: false, status: 401 } as Response)) as unknown as typeof fetch;
        expect(await uninstallGhlApp({ accessToken: 't', locationId: 'l', appId: 'a', fetchImpl: bad })).toBe(false);
        const boom = vi.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch;
        expect(await uninstallGhlApp({ accessToken: 't', locationId: 'l', appId: 'a', fetchImpl: boom })).toBe(false);
    });
});

describe('clearGhlOAuth', () => {
    it('removes OAuth tokens but keeps other settings', () => {
        const cleared = clearGhlOAuth({
            access_token: 'a', refresh_token: 'r', expires_at: 1, oauth_location_id: 'L', location_id: 'L',
            auth_method: 'oauth', enabled: true, trigger_config: { x: 1 },
        });
        expect(cleared).toMatchObject({
            access_token: null, refresh_token: null, expires_at: null, oauth_location_id: null,
            auth_method: null, enabled: false, location_id: 'L', trigger_config: { x: 1 },
        });
    });

    it('falls back to the API key connection when there is one', () => {
        expect(clearGhlOAuth({ access_token: 'a', api_key: 'k', auth_method: 'oauth', enabled: true }))
            .toMatchObject({ access_token: null, auth_method: 'api_key', enabled: true, api_key: 'k' });
    });
});

// ── disconnect → uninstall ──────────────────────────────────────────────────

describe('uninstallConnectionFromGhl', () => {
    const realFetch = globalThis.fetch;
    const originalClientId = process.env.GHL_CLIENT_ID;
    const originalAppId = process.env.GHL_APP_ID;
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        process.env.GHL_CLIENT_ID = 'app123-suffix';
        delete process.env.GHL_APP_ID;
        fetchMock = vi.fn(async () => ({ ok: true, status: 200 } as Response));
        globalThis.fetch = fetchMock as unknown as typeof fetch;
    });
    afterEach(() => {
        globalThis.fetch = realFetch;
        if (originalClientId === undefined) delete process.env.GHL_CLIENT_ID; else process.env.GHL_CLIENT_ID = originalClientId;
        if (originalAppId === undefined) delete process.env.GHL_APP_ID; else process.env.GHL_APP_ID = originalAppId;
    });

    const oauthGhl = {
        auth_method: 'oauth', access_token: 'tok', refresh_token: 'ref',
        expires_at: Date.now() + 60 * 60 * 1000, oauth_location_id: 'LOC', location_id: 'LOC',
    };

    it('uninstalls from HighLevel when the connection is OAuth and unshared', async () => {
        const { client } = fakeSupabase({ clients: [], agencies: [] });
        const outcome = await uninstallConnectionFromGhl(client, oauthGhl, { clientId: 'c1' });
        expect(outcome).toBe('uninstalled');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toBe('https://services.leadconnectorhq.com/marketplace/app/app123/installations');
    });

    it('skips API-key connections and missing config', async () => {
        const { client } = fakeSupabase({});
        expect(await uninstallConnectionFromGhl(client, { auth_method: 'api_key', api_key: 'k' }, {})).toBe('skipped');
        expect(await uninstallConnectionFromGhl(client, undefined, {})).toBe('skipped');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('skips when another client still uses the same location', async () => {
        const { client } = fakeSupabase({
            clients: [
                { id: 'c1', integrations: { ghl: oauthGhl } },
                { id: 'c2', integrations: { ghl: oauthGhl } },
            ],
            agencies: [],
        });
        expect(await uninstallConnectionFromGhl(client, oauthGhl, { clientId: 'c1' })).toBe('skipped');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('ignores the connection being removed itself and rows without tokens', async () => {
        const { client } = fakeSupabase({
            clients: [
                { id: 'c1', integrations: { ghl: oauthGhl } },
                { id: 'c2', integrations: { ghl: { ...oauthGhl, access_token: null } } },
            ],
            agencies: [{ id: 'a1', integrations: { ghl: { ...oauthGhl, access_token: null } } }],
        });
        expect(await uninstallConnectionFromGhl(client, oauthGhl, { clientId: 'c1' })).toBe('uninstalled');
    });

    it('reports failure (does not throw) when HighLevel rejects the call', async () => {
        fetchMock.mockResolvedValueOnce({ ok: false, status: 403 } as Response);
        const { client } = fakeSupabase({ clients: [], agencies: [] });
        expect(await uninstallConnectionFromGhl(client, oauthGhl, {})).toBe('failed');
    });

    it('skips when no app id can be determined', async () => {
        delete process.env.GHL_CLIENT_ID;
        const { client } = fakeSupabase({});
        expect(await uninstallConnectionFromGhl(client, oauthGhl, {})).toBe('skipped');
    });

    it('looks connections up with a text comparison (->>), not jsonb', async () => {
        const { client, filters } = fakeSupabase({ clients: [], agencies: [] });
        await uninstallConnectionFromGhl(client, oauthGhl, {});
        expect(filters.length).toBeGreaterThan(0);
        for (const f of filters) expect(f.column).toBe('integrations->ghl->>location_id');
    });
});

// ── UNINSTALL webhook → clear tokens ────────────────────────────────────────

describe('clearConnectionsForLocation', () => {
    it('clears OAuth tokens on every matching client and agency, keeping other settings', async () => {
        const ghl = { auth_method: 'oauth', access_token: 'a', refresh_token: 'r', oauth_location_id: 'LOC', location_id: 'LOC', enabled: true };
        const { client, updates } = fakeSupabase({
            clients: [{ id: 'c1', integrations: { ghl, hubspot: { portal_id: '1' } } }],
            agencies: [{ id: 'a1', integrations: { ghl: { ...ghl, api_key: 'k' } } }],
        });

        const result = await clearConnectionsForLocation(client, 'LOC');
        expect(result).toEqual({ agencyIds: ['a1'], clientIds: ['c1'] });

        const clientUpdate = updates.find(u => u.table === 'clients')!;
        const clientIntegrations = clientUpdate.payload.integrations as Record<string, Record<string, unknown>>;
        expect(clientIntegrations.ghl).toMatchObject({ access_token: null, refresh_token: null, enabled: false });
        expect(clientIntegrations.hubspot).toEqual({ portal_id: '1' });

        const agencyUpdate = updates.find(u => u.table === 'agencies')!;
        const agencyIntegrations = agencyUpdate.payload.integrations as Record<string, Record<string, unknown>>;
        expect(agencyIntegrations.ghl).toMatchObject({ access_token: null, auth_method: 'api_key', enabled: true, api_key: 'k' });
    });

    it('does nothing when no connection matches', async () => {
        const { client, updates } = fakeSupabase({ clients: [], agencies: [] });
        expect(await clearConnectionsForLocation(client, 'NOPE')).toEqual({ agencyIds: [], clientIds: [] });
        expect(updates).toHaveLength(0);
    });
});
