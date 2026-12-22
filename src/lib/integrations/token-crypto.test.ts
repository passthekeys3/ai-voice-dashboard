import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { encrypt, decrypt, isEncrypted } from '@/lib/crypto';
import { storeOAuthTokens } from '@/lib/auth/oauth-helpers';
import { createTokenRefreshCallback } from './resolve';
import { encryptIntegrationTokens, decryptToken } from './token-crypto';
import { getValidAccessToken as ghlToken } from './ghl/auth';
import { getValidAccessToken as hubspotToken } from './hubspot/auth';
import { getValidAccessToken as googleToken } from './gcal';
import { getValidCalendlyToken, buildCalendlyConfig } from './calendly';
import { sendSlackNotification } from './slack';

process.env.ENCRYPTION_KEY = 'test-only-key';

/** A supabase stand-in holding one integrations object, recording what is written. */
function fakeDb(integrations: Record<string, unknown>) {
    const writes: { table: string; integrations: Record<string, Record<string, string>> }[] = [];
    const client = {
        from: (table: string) => {
            const query = {
                select: () => query,
                eq: () => query,
                single: async () => ({ data: { integrations }, error: null }),
                update: (row: { integrations: Record<string, Record<string, string>> }) => {
                    writes.push({ table, integrations: row.integrations });
                    return query;
                },
                then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
            };
            return query;
        },
    };
    return { client: client as unknown as SupabaseClient, writes };
}

describe('token writes', () => {
    it.each([
        ['agency', undefined, 'agencies'],
        ['client', 'client-1', 'clients'],
    ])('storeOAuthTokens encrypts tokens at %s level and nothing else', async (_level, clientId, table) => {
        const db = fakeDb({ ghl: { location_id: 'loc-1' } });
        await storeOAuthTokens(db.client, 'ghl', 'agency-1', clientId, { access_token: 'at', refresh_token: 'rt', enabled: true });

        expect(db.writes[0].table).toBe(table);
        const ghl = db.writes[0].integrations.ghl;
        expect(isEncrypted(ghl.access_token)).toBe(true);
        expect([decrypt(ghl.access_token), decrypt(ghl.refresh_token)]).toEqual(['at', 'rt']);
        expect(ghl.location_id).toBe('loc-1');
    });

    it('encrypts refreshed tokens', async () => {
        const db = fakeDb({ hubspot: { portal_id: '42' } });
        await createTokenRefreshCallback(db.client, 'agency-1', null, 'hubspot', 'agency')({ accessToken: 'at2', refreshToken: 'rt2' });

        const hubspot = db.writes[0].integrations.hubspot;
        expect([decrypt(hubspot.access_token), decrypt(hubspot.refresh_token)]).toEqual(['at2', 'rt2']);
        expect(isEncrypted(hubspot.refresh_token)).toBe(true);
        expect(hubspot.portal_id).toBe('42');
    });

    it('encrypts tokens in a whole integrations object, leaving lookup fields and nulls alone', () => {
        const result = encryptIntegrationTokens({
            ghl: { access_token: 'at', location_id: 'loc-1' },
            slack: { access_token: null },
            api: { api_key: 'key-used-in-lookups' },
        }) as Record<string, Record<string, string | null>>;

        expect(isEncrypted(result.ghl.access_token!)).toBe(true);
        expect(result.ghl.location_id).toBe('loc-1');
        expect(result.slack.access_token).toBeNull();
        expect(result.api.api_key).toBe('key-used-in-lookups');
    });

    it('treats a value it cannot decrypt as no token', () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => {});
        expect(decryptToken('enc:bad')).toBeUndefined();
    });
});

describe('token reads', () => {
    const later = Date.now() + 3_600_000;
    const fetchMock = vi.fn();

    beforeEach(() => {
        fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    it.each([
        ['HighLevel', ghlToken],
        ['HubSpot', hubspotToken],
        ['Google Calendar', googleToken],
        ['Calendly', getValidCalendlyToken],
    ])('%s returns the decrypted token, and old plaintext as-is', async (_name, getToken) => {
        const stored = { access_token: encrypt('at')!, refresh_token: encrypt('rt')!, expires_at: later };
        expect(await getToken(stored)).toBe('at');
        expect(await getToken({ access_token: 'old', refresh_token: 'old-rt', expires_at: later })).toBe('old');
    });

    it('refreshes with the decrypted refresh token', async () => {
        process.env.HUBSPOT_CLIENT_ID = 'id';
        process.env.HUBSPOT_CLIENT_SECRET = 'secret';
        fetchMock.mockResolvedValue({ ok: true, json: async () => ({ access_token: 'new', refresh_token: 'new-rt', expires_in: 3600 }) });

        await hubspotToken({ access_token: encrypt('at')!, refresh_token: encrypt('rt')!, expires_at: 0 });

        expect((fetchMock.mock.calls[0][1].body as URLSearchParams).get('refresh_token')).toBe('rt');
        delete process.env.HUBSPOT_CLIENT_ID;
        delete process.env.HUBSPOT_CLIENT_SECRET;
    });

    it('decrypts for Calendly configs and Slack messages', async () => {
        expect(buildCalendlyConfig({ access_token: encrypt('cal')! })?.apiToken).toBe('cal');

        await sendSlackNotification({ access_token: encrypt('xoxb')!, channel_id: 'C1' }, { text: 'hi', blocks: [] });
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer xoxb');
    });
});
