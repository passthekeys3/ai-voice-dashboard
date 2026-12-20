import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

// Every subscription status the app writes must exist in the Postgres enum,
// or the write fails with 22P02. The trial-expiry cron wrote 'expired' for
// months while the enum had no such value, so ended trials never expired.

const root = process.cwd();
const migrationsDir = join(root, 'supabase', 'migrations');

function enumValuesFromMigrations(): Set<string> {
    const values = new Set<string>();
    for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
        const sql = readFileSync(join(migrationsDir, file), 'utf8');
        const create = sql.match(/CREATE\s+TYPE\s+subscription_status\s+AS\s+ENUM\s*\(([^)]*)\)/i);
        if (create) for (const m of create[1].matchAll(/'([^']+)'/g)) values.add(m[1]);
        for (const m of sql.matchAll(/ALTER\s+TYPE\s+subscription_status\s+ADD\s+VALUE\s+(?:IF\s+NOT\s+EXISTS\s+)?'([^']+)'/gi)) {
            values.add(m[1]);
        }
    }
    return values;
}

function appStatuses(): string[] {
    const src = readFileSync(join(root, 'src', 'types', 'database.ts'), 'utf8');
    const m = src.match(/export type SubscriptionStatus\s*=([^;]+);/);
    if (!m) throw new Error('SubscriptionStatus type not found');
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

describe('subscription_status enum', () => {
    it('has every status the app uses, including expired', () => {
        const enumValues = enumValuesFromMigrations();
        expect(enumValues.has('expired')).toBe(true);
        const missing = appStatuses().filter((s) => !enumValues.has(s));
        expect(missing).toEqual([]);
    });

    it('trial-expiry cron only writes statuses the enum has', () => {
        const route = readFileSync(join(root, 'src', 'app', 'api', 'cron', 'trial-expiry', 'route.ts'), 'utf8');
        const written = [...route.matchAll(/subscription_status:\s*'([^']+)'/g)].map((x) => x[1]);
        expect(written.length).toBeGreaterThan(0);
        const enumValues = enumValuesFromMigrations();
        expect(written.filter((s) => !enumValues.has(s))).toEqual([]);
    });
});
