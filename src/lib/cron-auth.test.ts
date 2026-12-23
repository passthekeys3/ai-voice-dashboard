import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => { throw new Error('reached the database'); } }));

const JOBS = {
    cleanup: () => import('@/app/api/cron/cleanup/route'),
    'client-reports': () => import('@/app/api/cron/client-reports/route'),
    'generate-invoices': () => import('@/app/api/cron/generate-invoices/route'),
    'process-scheduled-calls': () => import('@/app/api/cron/process-scheduled-calls/route'),
    'sync-all': () => import('@/app/api/cron/sync-all/route'),
    'trial-expiry': () => import('@/app/api/cron/trial-expiry/route'),
};

afterEach(() => vi.unstubAllEnvs());

describe.each(Object.entries(JOBS))('the %s job', (name, load) => {
    const call = async (method: 'GET' | 'POST', authorization?: string) => {
        const job = await load();
        const request = new NextRequest(`http://localhost/api/cron/${name}`, { method, headers: authorization ? { authorization } : {} });
        return (await job[method](request)).status;
    };

    it.each(['GET', 'POST'] as const)('turns away a %s without the secret', async (method) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubEnv('CRON_SECRET', 'right');
        expect(await call(method)).toBe(401);
        expect(await call(method, 'Bearer wrong')).toBe(401);
        expect(await call(method, 'Bearer right2')).toBe(401);
        expect(await call(method, 'right')).toBe(401);
        vi.stubEnv('CRON_SECRET', '');
        expect(await call(method, 'Bearer ')).toBe(503);
        expect(await call(method, 'Bearer right')).toBe(503);
    });

    it('lets the right secret through', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.stubEnv('CRON_SECRET', 'right');
        expect([401, 503]).not.toContain(await call('GET', 'Bearer right'));
    });
});
