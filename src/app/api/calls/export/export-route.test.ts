import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createFakeSupabase } from '@/lib/dnc/testing/fake-supabase';

let permissions: Record<string, boolean>;
const call = {
    id: 'c1', external_id: 'ext-1', status: 'completed', direction: 'inbound', duration_seconds: 60, cost_cents: 4242,
    from_number: '+14155550142', to_number: '+14155550100', summary: 'said in private', sentiment: 'positive',
    started_at: '2026-12-01T00:00:00Z', ended_at: null, agent: { name: 'Front desk' }, client: null,
};

const db = () => createFakeSupabase((table) => ({ data: table === 'agents' ? [{ id: 'agent-1' }] : [call] })).client;
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => db(), createClient: async () => db() }));
vi.mock('@/lib/permissions', () => ({ getUserPermissions: () => permissions }));
vi.mock('@/lib/auth', () => ({
    isAgencyAdmin: () => false,
    getCurrentUser: async () => ({
        agency: { id: 'agency-1' }, client: { id: 'client-1', name: 'Bright Dental' }, profile: { client_id: 'client-1' },
    }),
}));

const { GET } = await import('./route');
const csv = async () => {
    const res = await GET(new NextRequest('http://localhost/api/calls/export'));
    return { status: res.status, lines: (await res.text()).trim().split('\n') };
};

beforeEach(() => {
    permissions = { can_export_calls: true, show_costs: true, show_transcripts: true };
});

describe('GET /api/calls/export for a client login', () => {
    it('includes cost and summary when they are switched on', async () => {
        const { lines } = await csv();
        expect(lines[0]).toContain('Cost ($)');
        expect(lines[1]).toContain('42.42');
        expect(lines[1]).toContain('said in private');
    });

    it('leaves both out, heading and values, when they are switched off', async () => {
        permissions = { can_export_calls: true, show_costs: false, show_transcripts: false };
        const { lines } = await csv();
        expect(lines.join()).not.toMatch(/Cost|42\.42|Summary|private/);
        expect(lines[1].split(',')).toHaveLength(lines[0].split(',').length);
        expect(lines[1]).toContain('Bright Dental');
    });

    it('is refused without permission to export', async () => {
        permissions = { can_export_calls: false };
        expect((await csv()).status).toBe(403);
    });
});
