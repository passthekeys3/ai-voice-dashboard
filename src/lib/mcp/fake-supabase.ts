/** Test helper: just enough of supabase-js over plain arrays to run the MCP tools for real. */

export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

const read = (row: Row, path: string) =>
    path.split('.').reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row);

export function fakeSupabase(tables: Tables, writes: { table: string; op: string; rows: Row[] }[] = []) {
    let nextId = 1;
    return {
        rpc: async () => ({ data: [], error: null }),
        from(table: string) {
            const filters: ((row: Row) => boolean)[] = [];
            let columns = '*';
            let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
            let values: Row[] = [];
            let page: [number, number] | null = null;
            let sort: { key: string; ascending: boolean } | null = null;
            let single: 'one' | 'maybe' | null = null;

            const project = (row: Row): Row => {
                // Embeds and JSON paths are returned as stored; plain lists are cut to the named columns
                if (columns.trim() === '*' || /[(:]/.test(columns)) return row;
                return Object.fromEntries(columns.split(',').map((c) => [c.trim(), row[c.trim()] ?? null]));
            };
            const run = () => {
                const all = (tables[table] ??= []);
                let rows: Row[];
                if (op === 'insert') {
                    rows = values.map((v) => ({ id: `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`, ...v }));
                    all.push(...rows);
                } else {
                    rows = all.filter((row) => filters.every((f) => f(row)));
                    if (op === 'update') rows.forEach((row) => Object.assign(row, values[0]));
                    if (op === 'delete') tables[table] = all.filter((row) => !rows.includes(row));
                }
                if (op !== 'select') writes.push({ table, op, rows });
                const count = rows.length;
                if (sort) {
                    const { key, ascending } = sort;
                    rows = [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (ascending ? 1 : -1));
                }
                if (page) rows = rows.slice(page[0], page[1] + 1);
                const out = rows.map(project);
                if (single) {
                    const missing = single === 'one' && out.length !== 1 ? { code: 'PGRST116', message: 'no rows' } : null;
                    return { data: out[0] ?? null, error: missing, count };
                }
                return { data: out, error: null, count };
            };

            const chain = {
                select(cols = '*') { columns = cols; return chain; },
                insert(rows: Row | Row[]) { op = 'insert'; values = [rows].flat(); return chain; },
                update(row: Row) { op = 'update'; values = [row]; return chain; },
                delete() { op = 'delete'; return chain; },
                eq(k: string, v: unknown) { filters.push((r) => read(r, k) === v); return chain; },
                is(k: string, v: unknown) { filters.push((r) => (read(r, k) ?? null) === v); return chain; },
                in(k: string, v: unknown[]) { filters.push((r) => v.includes(read(r, k))); return chain; },
                gte(k: string, v: string) { filters.push((r) => String(read(r, k)) >= v); return chain; },
                lte(k: string, v: string) { filters.push((r) => String(read(r, k)) <= v); return chain; },
                lt(k: string, v: string) { filters.push((r) => String(read(r, k)) < v); return chain; },
                ilike(k: string, v: string) {
                    const text = v.replace(/^%|%$/g, '').toLowerCase();
                    filters.push((r) => String(read(r, k)).toLowerCase().includes(text));
                    return chain;
                },
                or(expression: string) {
                    const parts = expression.split(',').map((p) => p.split('.'));
                    filters.push((r) => parts.some(([k, how, v]) => (how === 'is' ? (r[k] ?? null) === null : r[k] === v)));
                    return chain;
                },
                order(key: string, { ascending = true } = {}) { sort ??= { key, ascending }; return chain; },
                limit(n: number) { page = [0, n - 1]; return chain; },
                range(from: number, to: number) { page = [from, to]; return chain; },
                single() { single = 'one'; return chain; },
                maybeSingle() { single = 'maybe'; return chain; },
                then(done: (v: unknown) => unknown, failed?: (e: unknown) => unknown) {
                    return Promise.resolve().then(run).then(done, failed);
                },
            };
            return chain;
        },
    };
}
