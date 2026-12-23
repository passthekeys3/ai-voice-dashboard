import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { ACTION_FIELD_DEFINITIONS } from '@/components/dashboard/workflows/ActionConfigFields';
import { actionTypes } from '@/components/dashboard/workflows/ActionTypeRegistry';
import { AI_CONFIG_KEYS } from './ai-builder';
import { ALLOWED_ACTION_TYPES_LIST } from './constants';
import { workflowTemplates } from './templates';

// A setting the handler never reads is silently ignored, so the user's choice does nothing.

const read = (file: string) => readFileSync(join(process.cwd(), 'src/lib/workflows', file), 'utf8');
const handlers = ['ghl', 'hubspot', 'google-calendar', 'calendly', 'communication', 'webhook'].map(f => read(`actions/${f}.ts`)).join('\n');
const shared = [...read('actions/crm.ts').matchAll(/^export (?:async )?(?:function|const) (\w+)[\s\S]*?(?=\n\n|$(?![\s\S]))/gm)];

/** Config keys the action's handler reads, taken from its source */
function keysRead(type: string): Set<string> {
    const name = 'handle' + type.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join('');
    const start = handlers.search(new RegExp(`export (?:async function ${name}\\(|const ${name} = )`));
    if (start < 0) throw new Error(`No handler ${name}`);
    const end = handlers.indexOf('\nexport ', start + 1);
    let body = handlers.slice(start, end < 0 ? undefined : end);
    // What the CRM steps read through a shared helper
    for (const [source, helper] of shared) if (body.includes(`${helper}(`)) body += source;
    return new Set([
        ...[...body.matchAll(/\b(?:rawConfig|config|settings|action\.config)\??\.(\w+)/g)].map(m => m[1]),
        ...[...body.matchAll(/settings\[`\$\{mood\}(\w+)`\]/g)].flatMap(m => [`positive${m[1]}`, `negative${m[1]}`]),
    ]);
}

const unread = (type: string, keys: string[]) => {
    const known = keysRead(type);
    return keys.filter(k => !known.has(k));
};

describe('workflow action settings', () => {
    it('every allowed action has a form and appears in the editor', () => {
        expect(Object.keys(ACTION_FIELD_DEFINITIONS).sort()).toEqual(
            ALLOWED_ACTION_TYPES_LIST.filter(t => t !== 'gcal_check_availability').sort()); // retired, never had useful settings
        expect(actionTypes.map(t => t.value).sort()).toEqual([...ALLOWED_ACTION_TYPES_LIST].sort());
    });

    it.each(Object.entries(ACTION_FIELD_DEFINITIONS))('%s reads every field on its form', (type, fields) => {
        expect(unread(type, fields.map(f => f.key))).toEqual([]);
    });

    it('templates only set what their actions read', () => {
        for (const t of workflowTemplates) {
            for (const a of t.actions) expect([t.id, a.type, unread(a.type, Object.keys(a.config))]).toEqual([t.id, a.type, []]);
        }
    });

    it('the AI builder only suggests settings that are read, and its schema allows them', () => {
        const lines = [...read('ai-builder.ts').matchAll(/^- "(\w+)" — .*?Config: (?:(\{.*?\})(?: \(.*)?|same as (\w+))$/gm)];
        expect(lines.length).toBeGreaterThan(25);
        for (const [, type, config] of lines) {
            if (!config) continue;
            const keys = [...config.replace(/\[.*?\]/g, '').matchAll(/"(\w+)":/g)].map(m => m[1]).filter(k => k !== 'headers'); // headers has its own shape
            expect([type, unread(type, keys)]).toEqual([type, []]);
            expect([type, keys.filter(k => !AI_CONFIG_KEYS.includes(k))]).toEqual([type, []]);
        }
    });
});
