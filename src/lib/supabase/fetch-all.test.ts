import { describe, expect, it, vi } from 'vitest';
import { fetchAll } from './fetch-all';

/** Like Supabase: never more than 1,000 rows in one answer */
const table = (size: number) => vi.fn(async (from: number, to: number) => ({
    data: Array.from({ length: Math.max(0, Math.min(size, to + 1, from + 1000) - from) }, (_, i) => from + i),
    error: null,
}));

describe('fetchAll', () => {
    it.each([[0, 1], [999, 1], [1000, 2], [2500, 3]])('loads all %i rows in %i requests', async (size, requests) => {
        const page = table(size);
        const { data } = await fetchAll<number>(page);
        expect(data).toHaveLength(size);
        expect(new Set(data).size).toBe(size);
        expect(page).toHaveBeenCalledTimes(requests);
    });

    it('stops at the cap', async () => {
        const page = table(9000);
        expect((await fetchAll(page, 2500)).data).toHaveLength(2500);
        expect(page).toHaveBeenLastCalledWith(2000, 2499);
    });

    it('returns no rows when a later page fails, so a partial total is never shown', async () => {
        const page = vi.fn(async (from: number) => from === 0
            ? { data: Array(1000).fill(1), error: null }
            : { data: null, error: { code: '57014' } });
        expect(await fetchAll(page)).toEqual({ data: [], error: { code: '57014' } });
    });
});
