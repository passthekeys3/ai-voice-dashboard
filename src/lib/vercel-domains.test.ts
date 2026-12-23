import { afterEach, expect, it, vi } from 'vitest';
import * as domains from './vercel-domains';

const ANSWERS: Record<string, () => Promise<Response>> = {
    ok: async () => Response.json({ name: 'app.acme.com', verified: false }),
    'not there': async () => Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 }),
    'already added': async () => Response.json({ error: { code: 'domain_already_exists', message: 'Exists' } }, { status: 409 }),
    'unexplained failure': async () => Response.json({}, { status: 500 }),
    unreachable: async () => { throw new Error('down'); },
};

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(['addDomainToVercel', 'removeDomainFromVercel', 'getDomainFromVercel', 'verifyDomainOnVercel'] as const)('%s', async (name) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const log: Record<string, unknown> = {};
    vi.stubEnv('VERCEL_TOKEN', '');
    log['not set up'] = await domains[name]('App.Acme.com');
    vi.stubEnv('VERCEL_TOKEN', 't');
    vi.stubEnv('VERCEL_PROJECT_ID', 'p');
    vi.stubEnv('VERCEL_TEAM_ID', 'team');
    for (const [label, answer] of Object.entries(ANSWERS)) {
        const fetch = vi.fn(answer);
        vi.stubGlobal('fetch', fetch);
        log[label] = await domains[name]('App.Acme.com');
        const [url, { method, body, headers }] = fetch.mock.calls[0] as unknown as [string, RequestInit];
        log.asked = `${method} ${url} ${body ?? ''} ${(headers as Record<string, string>).Authorization}`;
    }
    expect(log).toMatchSnapshot();
});
