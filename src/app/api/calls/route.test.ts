import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const getCurrentUser = vi.fn();
let role: string;
let orFilter: string | undefined;
let tables: string[];

vi.mock('@/lib/auth', () => ({ getCurrentUser, isAgencyAdmin: () => role === 'agency_admin' }));
vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({
        from: (table: string) => {
            tables.push(table);
            let named = false;
            const rows = () => {
                if (table === 'agents') return named ? [] : [{ id: 'agent-1' }];
                if (table === 'clients') return [{ id: 'client-1' }];
                return [{ id: 'call-1' }];
            };
            const query: Record<string, unknown> = {
                then: (resolve: (v: unknown) => void) => resolve({ data: rows(), error: null, count: 1 }),
            };
            for (const m of ['select', 'order', 'range', 'in', 'eq', 'gte', 'lte']) query[m] = () => query;
            query.ilike = () => { named = true; return query; };
            query.or = (filter: string) => { orFilter = filter; return query; };
            return query;
        },
    }),
}));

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

    it('still strips characters that could change the filter', async () => {
        const filter = await search('a),status.eq.(failed');
        expect(filter).toContain('from_number.ilike.%astatuseqfailed%');
    });
});
