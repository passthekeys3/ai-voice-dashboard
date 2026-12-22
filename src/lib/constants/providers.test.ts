import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { VOICE_PROVIDERS } from './config';

const migrations = readdirSync('supabase/migrations').sort()
    .map((file) => readFileSync(`supabase/migrations/${file}`, 'utf8')).join('\n');

it.each(['agents', 'calls'])('the database accepts every voice provider in %s', (table) => {
    const rules = [...migrations.matchAll(new RegExp(`add constraint ${table}_provider_check\\s+check \\(provider in \\(([^)]*)\\)`, 'gi'))];
    const allowed = rules.at(-1)![1].split(',').map((p) => p.trim().replaceAll("'", ''));
    expect(allowed.sort()).toEqual([...VOICE_PROVIDERS].sort());
});
