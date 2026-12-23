import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ProcessedCall } from './post-process';

let calendly: Record<string, unknown> | undefined;
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }));
vi.mock('@/lib/integrations/resolve', () => ({
    resolveIntegrations: async () => ({ integrations: { calendly }, source: { calendly: 'agency' } }),
    createTokenRefreshCallback: () => async () => {},
}));

const { resolveAllIntegrationConfigs } = await import('./post-process');
const resolve = async () =>
    (await resolveAllIntegrationConfigs({} as never, { agencyId: 'a', clientId: null } as ProcessedCall)).calendly;

describe('Calendly in workflows', () => {
    beforeEach(() => { calendly = undefined; });

    it('works for an account connected with the Connect button', async () => {
        calendly = { enabled: true, access_token: 'oauth', expires_at: Date.now() + 3_600_000, user_uri: 'U1' };
        expect(await resolve()).toEqual({ apiToken: 'oauth', userUri: 'U1', defaultEventTypeUri: undefined });
    });

    it('still works with a manually added token', async () => {
        calendly = { enabled: true, api_token: 'manual', user_uri: 'U1', default_event_type_uri: 'E1' };
        expect(await resolve()).toEqual({ apiToken: 'manual', userUri: 'U1', defaultEventTypeUri: 'E1' });
    });

    it.each([[{ enabled: false, access_token: 'oauth' }], [{ enabled: true }]])('stays off for %j', async (config) => {
        calendly = config;
        expect(await resolve()).toBeUndefined();
    });
});
