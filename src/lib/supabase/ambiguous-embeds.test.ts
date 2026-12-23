import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// These tables are linked by more than one foreign key, so Supabase rejects a
// lookup that doesn't name which link to use (PGRST201).
const AMBIGUOUS = [
    { from: 'experiments', embed: 'experiment_variants' },
    { from: 'experiment_variants', embed: 'experiments' },
    { from: 'phone_numbers', embed: 'agents' },
    { from: 'agents', embed: 'phone_numbers' },
];

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join('src', file));

/** The text of each query on `table`, up to the next `.from(` */
function queriesOn(source: string, table: string) {
    return source.split('.from(').slice(1).filter((query) => query.startsWith(`'${table}'`));
}

describe('lookups between tables with more than one link', () => {
    it.each(AMBIGUOUS)('$from names its link to $embed', ({ from, embed }) => {
        const unnamed = new RegExp(`\\.select\\(\\s*(['"\`])(?:(?!\\1)[\\s\\S])*\\b${embed}\\(`);
        const offenders = files.filter((file) =>
            queriesOn(readFileSync(file, 'utf8'), from).some((query) => unnamed.test(query)));
        expect(offenders).toEqual([]);
    });
});
