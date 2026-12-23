/** Supabase returns at most this many rows per request, whatever `.limit()` asks for */
const PAGE = 1000;
/** Protects memory on high-volume agencies */
const MAX_ROWS = 50_000;

interface PageResult {
    data: unknown;
    error: { code?: string; message?: string } | null;
}

/**
 * Loads every row of a query, a page at a time. The query must end with `.range(from, to)` and
 * have an order that never ties (finish with `.order('id')`), or rows can repeat or go missing.
 */
export async function fetchAll<T>(
    page: (from: number, to: number) => PromiseLike<PageResult>,
    max = MAX_ROWS,
): Promise<{ data: T[]; error: PageResult['error'] }> {
    const rows: T[] = [];
    while (rows.length < max) {
        const { data, error } = await page(rows.length, Math.min(rows.length + PAGE, max) - 1);
        // Part of the rows would look like a real, smaller total
        if (error) return { data: [], error };
        const batch = (data ?? []) as T[];
        for (const row of batch) rows.push(row);
        if (batch.length < PAGE) break;
    }
    return { data: rows, error: null };
}
