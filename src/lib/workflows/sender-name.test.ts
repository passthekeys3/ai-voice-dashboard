import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Workflow } from '@/types';
import { executeWorkflows } from './executor';

const fetchMock = vi.fn();
let agency: { data: unknown; error: { code: string } | null };
let agencyReads: number;

/** Only what the runner touches: the agency lookup and the execution log */
const supabase = {
    from: (table: string) => table === 'agencies'
        ? { select: () => ({ eq: () => ({ single: async () => { agencyReads++; return agency; } }) }) }
        : {
            insert: () => ({ select: () => ({ single: async () => ({ data: { id: 'log' } }) }) }),
            update: () => ({ eq: async () => ({ error: null }) }),
        },
} as unknown as SupabaseClient;

const email = { type: 'send_email', config: { to: 'jane@example.com', subject: 'Your call', body: '<p>Hi</p>' } };
const run = (actions: unknown[]) => executeWorkflows(
    [{ id: 'w', name: 'W', is_active: true, trigger: 'call_ended', conditions: [], actions } as unknown as Workflow],
    { call_id: 'c', agent_id: 'a', status: 'completed', direction: 'inbound', duration_seconds: 1, cost_cents: 0 },
    undefined, undefined, undefined, undefined,
    { supabase, agencyId: 'agency' },
);
const senders = () => fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).from as string);

beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test_key');
    vi.stubEnv('RESEND_FROM_EMAIL', 'BuildVoiceAI <noreply@buildvoiceai.com>');
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
    agency = { data: { name: 'Bright LLC', branding: { company_name: 'Bright Agency' } }, error: null };
    agencyReads = 0;
});
afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('who a workflow email comes from', () => {
    it('is the agency, read once however many emails there are', async () => {
        const [result] = await run([email, email]);
        expect(result.actions_failed).toBe(0);
        expect(senders()).toEqual(Array(2).fill('"Bright Agency" <noreply@buildvoiceai.com>'));
        expect(agencyReads).toBe(1);
    });

    it('is the account name when no brand name is set', async () => {
        agency.data = { name: 'Bright LLC', branding: null };
        await run([email]);
        expect(senders()).toEqual(['"Bright LLC" <noreply@buildvoiceai.com>']);
    });

    it('still sends, without our name, when the agency can\'t be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        agency = { data: null, error: { code: '57014' } };
        const [result] = await run([email]);
        expect(result.actions_failed).toBe(0);
        expect(senders()).toEqual(['"Your account team" <noreply@buildvoiceai.com>']);
    });

    it('is not looked up for workflows without an email', async () => {
        await run([]);
        expect(agencyReads).toBe(0);
    });
});
