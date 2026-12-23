import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';
import { agencyIdFromCrmKey, createCrmKey, isCrmKey } from './crm-key';

const AGENCY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const handleTriggerCall = vi.fn();
let fake: ReturnType<typeof createFakeSupabase>;
let tierError: string | null;
let repeats: { data?: unknown; error?: unknown };
let agency: Record<string, unknown> | null;
let agencyError: unknown;

vi.mock('./handler', () => ({ handleTriggerCall: (...a: unknown[]) => handleTriggerCall(...a) }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => fake.client }));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => tierError }));

const { handleCrmTrigger } = await import('./crm');
const created = createCrmKey(AGENCY_ID);
const lead = { phone_number: '(415) 555-0100', contact_id: 'c1', contact_name: 'Dana' };

function post(body: unknown, key: string | null = created.key, provider: 'ghl' | 'hubspot' = 'ghl') {
    return handleCrmTrigger(new NextRequest(`https://app.test/api/${provider}/trigger-call`, {
        method: 'POST',
        headers: key ? { authorization: `Bearer ${key}` } : {},
        body: typeof body === 'string' ? body : JSON.stringify(body),
    }), provider);
}

beforeEach(() => {
    const config = { enabled: true, default_agent_id: 'agent-1', key_hash: created.key_hash };
    agency = { id: AGENCY_ID, integrations: { ghl: { trigger_config: config } }, calling_window: null };
    agencyError = null;
    tierError = null;
    repeats = { data: [] };
    handleTriggerCall.mockReset();
    handleTriggerCall.mockImplementation(async () => NextResponse.json({ success: true }));
    fake = createFakeSupabase((table) => (table === 'agencies' ? { data: agency, error: agencyError } : repeats));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('CRM call keys', () => {
    it('names its agency and matches only its own hash', () => {
        const other = createCrmKey(AGENCY_ID);
        expect(agencyIdFromCrmKey(created.key)).toBe(AGENCY_ID);
        expect(isCrmKey(created.key, created.key_hash)).toBe(true);
        expect(isCrmKey(other.key, created.key_hash)).toBe(false);
        expect(isCrmKey(created.key, undefined)).toBe(false);
        expect(isCrmKey(created.key, '')).toBe(false);
        expect(JSON.stringify([created.key_hash, created.key_hint])).not.toContain(created.key);
    });

    it.each(['', 'crm_', 'pdy_sk_abc', `${created.key}0`, created.key.toUpperCase()])('rejects %s', (key) => {
        expect(agencyIdFromCrmKey(key)).toBeNull();
    });
});

describe('handleCrmTrigger', () => {
    it('starts a call for a contact', async () => {
        expect((await post(lead)).status).toBe(200);
        expect(handleTriggerCall.mock.calls[0][0]).toMatchObject({
            agencyId: AGENCY_ID, triggerSource: 'ghl_trigger', phoneNumber: '+14155550100', contactName: 'Dana',
            crmContactId: 'c1', crmContactIdField: 'ghl_contact_id', logTable: 'ghl_trigger_log',
        });
    });

    it('takes a HubSpot record ID sent as a number', async () => {
        agency!.integrations = { hubspot: { trigger_config: { enabled: true, key_hash: created.key_hash } } };
        expect((await post({ ...lead, contact_id: 501 }, created.key, 'hubspot')).status).toBe(200);
        expect(handleTriggerCall.mock.calls[0][0]).toMatchObject({ crmContactId: '501', crmContactIdField: 'hubspot_contact_id' });
    });

    it.each([
        ['no key', null, 'ghl'],
        ['another key for the same agency', createCrmKey(AGENCY_ID).key, 'ghl'],
        ["the other CRM's address", created.key, 'hubspot'],
    ] as const)('refuses %s', async (_name, key, provider) => {
        expect((await post(lead, key, provider)).status).toBe(401);
        expect(handleTriggerCall).not.toHaveBeenCalled();
    });

    it('refuses when the agency is unknown, the switch is off, or the plan lacks it', async () => {
        const saved = agency;
        agency = null;
        expect((await post(lead)).status).toBe(401);
        agency = { ...saved, integrations: { ghl: { trigger_config: { enabled: false, key_hash: created.key_hash } } } };
        expect((await post(lead)).status).toBe(403);
        agency = saved;
        tierError = 'Growth plan needed';
        expect((await post(lead)).status).toBe(403);
        expect(handleTriggerCall).not.toHaveBeenCalled();
    });

    it.each([['no phone', { ...lead, phone_number: '' }], ['a bad phone', { ...lead, phone_number: '12' }], ['no JSON', 'hello']])('answers 400 to %s', async (_name, body) => {
        expect((await post(body)).status).toBe(400);
        expect(handleTriggerCall).not.toHaveBeenCalled();
    });

    it('does not call the same number twice when the CRM repeats itself', async () => {
        repeats = { data: [{ id: 'log-1' }] };
        const res = await post(lead);
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ status: 'duplicate' });
        expect(handleTriggerCall).not.toHaveBeenCalled();
    });

    // HubSpot repeats anything but a 4xx for up to three days
    it('never answers with a 5xx', async () => {
        handleTriggerCall.mockImplementation(async () => NextResponse.json({ error: 'Provider down' }, { status: 502 }));
        const res = await post(lead);
        expect([res.status, await res.json()]).toEqual([422, { error: 'Provider down' }]);

        repeats = { error: { code: '57014' } };
        expect((await post(lead)).status).toBe(422);
        agencyError = { code: '57014' };
        expect((await post(lead)).status).toBe(422);
    });
});
