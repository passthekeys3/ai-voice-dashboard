/**
 * Minimal table-aware Supabase fake for tests: every builder method returns the chain,
 * the chain is awaitable, and `respond(table, ops)` decides what the query resolves to.
 */

export interface RecordedOp { method: string; args: unknown[] }
export interface RecordedQuery { table: string; ops: RecordedOp[] }
export type Result = { data?: unknown; error?: unknown; count?: number | null };

const METHODS = [
    'select', 'insert', 'update', 'upsert', 'delete', 'eq', 'neq', 'in', 'is', 'not', 'or', 'like', 'ilike',
    'lt', 'lte', 'gte', 'order', 'limit', 'range', 'single', 'maybeSingle',
];

export function createFakeSupabase(respond: (table: string, ops: RecordedOp[]) => Result | undefined) {
    const queries: RecordedQuery[] = [];
    const client = {
        from(table: string) {
            const q: RecordedQuery = { table, ops: [] };
            queries.push(q);
            const chain: Record<string, unknown> = {};
            for (const m of METHODS) {
                chain[m] = (...args: unknown[]) => { q.ops.push({ method: m, args }); return chain; };
            }
            chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
                const r = respond(table, q.ops) ?? {};
                return Promise.resolve({ data: r.data ?? null, error: r.error ?? null, count: r.count ?? null }).then(res, rej);
            };
            return chain;
        },
        rpc: async () => ({ data: null, error: null }),
    };
    const has = (q: RecordedQuery, method: string) => q.ops.some((o) => o.method === method);
    return {
        client,
        queries,
        on: (table: string, method?: string) =>
            queries.filter((q) => q.table === table && (!method || has(q, method))),
    };
}
