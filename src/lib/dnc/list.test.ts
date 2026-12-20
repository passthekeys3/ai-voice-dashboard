import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { findBlockedNumbers, isOnDoNotCallList, addToDoNotCallList } from './list';

interface Fake {
    client: SupabaseClient;
    inCalls: { column: string; values: string[] }[];
    eqs: [string, unknown][];
    upserts: { rows: Record<string, unknown>[]; opts: unknown }[];
}

function fake(opts: { listed?: string[]; error?: { code: string }; added?: (rows: Record<string, unknown>[]) => number }): Fake {
    const f: Fake = { client: null as unknown as SupabaseClient, inCalls: [], eqs: [], upserts: [] };
    f.client = {
        from: () => {
            let current: { values: string[] } | null = null;
            const chain: Record<string, unknown> = {
                select: () => chain,
                eq: (c: string, v: unknown) => { f.eqs.push([c, v]); return chain; },
                in: (column: string, values: string[]) => {
                    f.inCalls.push({ column, values });
                    current = { values };
                    return chain;
                },
                upsert: (rows: Record<string, unknown>[], o: unknown) => {
                    f.upserts.push({ rows, opts: o });
                    const n = opts.added ? opts.added(rows) : rows.length;
                    current = { values: Array.from({ length: n }, (_, i) => String(i)) };
                    return chain;
                },
                then: (res: (v: unknown) => unknown) => {
                    if (opts.error) return Promise.resolve({ data: null, error: opts.error }).then(res);
                    const data = f.upserts.length
                        ? current!.values.map((id) => ({ id }))
                        : (current?.values ?? []).filter((p) => (opts.listed ?? []).includes(p)).map((phone) => ({ phone }));
                    return Promise.resolve({ data, error: null }).then(res);
                },
            };
            return chain;
        },
    } as unknown as SupabaseClient;
    return f;
}

describe('findBlockedNumbers', () => {
    it('normalizes inputs, scopes to the agency and returns the listed ones', async () => {
        const f = fake({ listed: ['+14155550100'] });
        const blocked = await findBlockedNumbers(f.client, 'agency-1', ['(415) 555-0100', '+14155550199']);
        expect([...blocked]).toEqual(['+14155550100']);
        expect(f.eqs).toContainEqual(['agency_id', 'agency-1']);
        expect(f.inCalls[0].values).toEqual(['+14155550100', '+14155550199']);
    });

    it('compares values it cannot normalize as they are', async () => {
        const f = fake({ listed: [] });
        await findBlockedNumbers(f.client, 'a', ['not-a-phone']);
        expect(f.inCalls[0].values).toEqual(['not-a-phone']);
    });

    it('chunks the lookup at 200 numbers', async () => {
        const f = fake({ listed: [] });
        const phones = Array.from({ length: 450 }, (_, i) => `+1415${String(2000000 + i)}`);
        await findBlockedNumbers(f.client, 'a', phones);
        expect(f.inCalls.map((c) => c.values.length)).toEqual([200, 200, 50]);
    });

    it('makes no query for an empty list', async () => {
        const f = fake({});
        expect((await findBlockedNumbers(f.client, 'a', [])).size).toBe(0);
        expect(f.inCalls).toHaveLength(0);
    });

    it('throws when the query fails', async () => {
        const f = fake({ error: { code: '42501' } });
        await expect(findBlockedNumbers(f.client, 'a', ['+14155550100'])).rejects.toThrow(/lookup failed/);
    });
});

describe('isOnDoNotCallList', () => {
    it('is true for a listed number written another way, false otherwise', async () => {
        const f = fake({ listed: ['+14155550100'] });
        expect(await isOnDoNotCallList(f.client, 'a', '415-555-0100')).toBe(true);
        expect(await isOnDoNotCallList(f.client, 'a', '+14155550123')).toBe(false);
    });

    it('throws when the query fails', async () => {
        await expect(isOnDoNotCallList(fake({ error: { code: 'x' } }).client, 'a', '+14155550100')).rejects.toThrow();
    });
});

describe('addToDoNotCallList', () => {
    it('upserts with ignoreDuplicates on agency_id,phone and returns the rows actually added', async () => {
        const f = fake({ added: () => 1 });
        const added = await addToDoNotCallList(f.client, 'agency-1', [
            { phone: '(415) 555-0100', source: 'manual', reason: 'asked by email', created_by: 'u1' },
            { phone: '+14155550101', source: 'manual' },
        ]);
        expect(added).toBe(1);
        expect(f.upserts[0].opts).toEqual({ onConflict: 'agency_id,phone', ignoreDuplicates: true });
        expect(f.upserts[0].rows[0]).toMatchObject({ agency_id: 'agency-1', phone: '+14155550100', source: 'manual', reason: 'asked by email', created_by: 'u1' });
    });

    it('writes in chunks of 500', async () => {
        const f = fake({});
        const entries = Array.from({ length: 1100 }, (_, i) => ({ phone: `+1415${String(3000000 + i)}`, source: 'import' as const }));
        expect(await addToDoNotCallList(f.client, 'a', entries)).toBe(1100);
        expect(f.upserts.map((u) => u.rows.length)).toEqual([500, 500, 100]);
    });

    it('throws when a write fails', async () => {
        await expect(addToDoNotCallList(fake({ error: { code: 'x' } }).client, 'a', [{ phone: '+14155550100', source: 'manual' }])).rejects.toThrow(/write failed/);
    });
});
