import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const getCurrentUser = vi.fn();
let role: string;
let orFilter: string | undefined;
let tables: string[];
let permissions: Record<string, boolean>;

vi.mock('@/lib/auth', () => ({ getCurrentUser, isAgencyAdmin: () => role === 'agency_admin' }));
const db = () => ({
        from: (table: string) => {
            tables.push(table);
            let named = false;
            const rows = () => {
                if (table === 'agents') return named ? [] : [{ id: 'agent-1' }];
                if (table === 'clients') return [{ id: 'client-1' }];
                return [{ id: 'call-1', cost_cents: 4242, transcript: 'said in private' }];
            };
            const query: Record<string, unknown> = {
                then: (resolve: (v: unknown) => void) => resolve({ data: rows(), error: null, count: 1 }),
            };
            for (const m of ['select', 'order', 'range', 'in', 'eq', 'gte', 'lte']) query[m] = () => query;
            query.ilike = () => { named = true; return query; };
            query.or = (filter: string) => { orFilter = filter; return query; };
            return query;
        },
});
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => db(), createServiceClient: () => db() }));
vi.mock('@/lib/permissions', () => ({ getUserPermissions: () => permissions }));

const { GET } = await import('./route');
const search = async (term: string) => {
    const res = await GET(new NextRequest(`http://localhost/api/calls?search=${encodeURIComponent(term)}`));
    expect(res.status).toBe(200);
    return orFilter ?? '';
};

describe('GET /api/calls search', () => {
    beforeEach(() => {
        role = 'agency_admin';
        orFilter = undefined;
        tables = [];
        permissions = { show_costs: true, show_transcripts: true, allow_playback: true };
        getCurrentUser.mockResolvedValue({ agency: { id: 'agency-1' }, client: { id: 'client-9' } });
    });

    it('finds a phone number typed the way it is shown', async () => {
        const filter = await search('(415) 555-0142');
        expect(filter).toContain('from_number.ilike.%4155550142%');
        expect(filter).toContain('to_number.ilike.%4155550142%');
    });

    it('lets an agency search by client name', async () => {
        expect(await search('Bright Dental')).toContain('client_id.in.(client-1)');
    });

    it('never looks up other clients for a client login', async () => {
        role = 'client_admin';
        expect(await search('Bright Dental')).not.toContain('client_id');
        expect(tables).not.toContain('clients');
    });

    it('leaves out what the agency switched off for a client login', async () => {
        role = 'client_admin';
        permissions = { show_costs: false, show_transcripts: false, allow_playback: false };
        const res = await GET(new NextRequest('http://localhost/api/calls?search=private'));
        expect(await res.text()).not.toMatch(/4242|cost|said in private/);
        // A match on hidden words would reveal that they were said
        expect(orFilter).not.toContain('transcript');
    });

    it('shows nothing to a client login without a client', async () => {
        role = 'client_admin';
        getCurrentUser.mockResolvedValue({ agency: { id: 'agency-1' } });
        const res = await GET(new NextRequest('http://localhost/api/calls'));
        expect((await res.json()).data).toEqual([]);
        expect(tables).toEqual([]);
    });

    it('still strips characters that could change the filter', async () => {
        const filter = await search('a),status.eq.(failed');
        expect(filter).toContain('from_number.ilike.%astatuseqfailed%');
    });
});
