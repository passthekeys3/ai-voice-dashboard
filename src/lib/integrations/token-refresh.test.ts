import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getValidAccessToken as ghlToken } from './ghl/auth';
import { getValidAccessToken as hubspotToken } from './hubspot/auth';
import { getValidAccessToken as googleToken } from './gcal';
import { getValidCalendlyToken } from './calendly';
import { unavailableIntegrations } from './availability';

const expired = (customer: string) => ({ access_token: `old-${customer}`, refresh_token: `rt-${customer}`, expires_at: 1 });

describe.each([
    ['HighLevel', 'GHL', ghlToken],
    ['HubSpot', 'HUBSPOT', hubspotToken],
    ['Google Calendar', 'GOOGLE', googleToken],
    ['Calendly', 'CALENDLY', getValidCalendlyToken],
])('%s token refresh', (_name, env, getToken) => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        vi.stubEnv(`${env}_CLIENT_ID`, 'id');
        vi.stubEnv(`${env}_CLIENT_SECRET`, 'secret');
        fetchMock.mockReset().mockImplementation(async (_url: string, init: { body: URLSearchParams }) => {
            await new Promise((resolve) => setTimeout(resolve, 5));
            const customer = init.body.get('refresh_token')!.slice(3);
            return { ok: true, json: async () => ({ access_token: `new-${customer}`, refresh_token: 'next', expires_in: 3600 }) };
        });
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it("never gives one customer another customer's token", async () => {
        const save = { a: vi.fn(async () => {}), b: vi.fn(async () => {}) };
        expect(await Promise.all([getToken(expired('a'), save.a), getToken(expired('b'), save.b)])).toEqual(['new-a', 'new-b']);
        expect(save.a).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'new-a' }));
        expect(save.b).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'new-b' }));
    });

    it('refreshes the same token only once at a time', async () => {
        expect(await Promise.all([getToken(expired('a')), getToken(expired('a'))])).toEqual(['new-a', 'new-a']);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await getToken(expired('a'));
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe('unavailableIntegrations', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('lists connections missing either credential', () => {
        for (const env of ['GHL', 'HUBSPOT', 'GOOGLE', 'CALENDLY', 'SLACK']) {
            vi.stubEnv(`${env}_CLIENT_ID`, 'id');
            vi.stubEnv(`${env}_CLIENT_SECRET`, 'secret');
        }
        expect(unavailableIntegrations()).toEqual([]);
        vi.stubEnv('CALENDLY_CLIENT_SECRET', '');
        expect(unavailableIntegrations()).toEqual(['calendly']);
    });
});
