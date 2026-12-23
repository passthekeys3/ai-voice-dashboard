import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Code whose text lands in a client's own CRM, calendar, Slack or inbox */
const DIRS = ['src/lib/integrations', 'src/lib/workflows/actions', 'src/lib/webhooks'];

const files = DIRS.flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .map((f) => join(dir, f)));

describe('what we write into clients\' own tools', () => {
    it('never names us', () => {
        const named = files.flatMap((file) => readFileSync(file, 'utf8').split('\n')
            .map((line, i) => ({ line: line.replace(/^\s*(\/\/|\*|\/\*).*/, ''), at: `${file}:${i + 1}` }))
            .filter(({ line }) => /['"`][^'"`]*BuildVoiceAI/.test(line))
            .map(({ at }) => at));
        expect(files.length).toBeGreaterThan(20);
        expect(named).toEqual([]);
    });
});
