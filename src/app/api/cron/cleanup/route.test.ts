import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';

const asked: unknown[] = [];
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: (table: string) => {
            const steps: unknown[] = [table];
            const query: Record<string, unknown> = {
                then: (resolve: (v: unknown) => void) => {
                    asked.push(steps);
                    resolve(table === 'webhook_events' ? { count: null, error: { code: '57014' } } : { count: asked.length, error: null });
                },
            };
            for (const name of ['delete', 'in', 'lt']) query[name] = (...args: unknown[]) => { steps.push([name, ...args]); return query; };
            return query;
        },
    }),
}));

afterEach(() => vi.unstubAllEnvs());

it('deletes only what is past its keep-by date, and carries on past a failure', async () => {
    vi.useFakeTimers({ now: new Date('2026-06-30T00:00:00Z'), toFake: ['Date'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubEnv('CRON_SECRET', 's');
    const { GET } = await import('./route');
    const response = await GET(new NextRequest('http://localhost/api/cron/cleanup', { headers: { authorization: 'Bearer s' } }));
    expect({ asked, status: response.status, body: await response.json() }).toMatchSnapshot();
});
