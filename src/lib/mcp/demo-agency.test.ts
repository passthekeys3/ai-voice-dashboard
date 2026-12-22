import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENTS } from '../../../scripts/demo-agency/agents.mjs';

const seed = readFileSync('scripts/demo-agency/seed.sql', 'utf8');

describe('demo agency for app-store reviewers', () => {
    it('has a greeting, a prompt and calls for every agent', () => {
        expect(AGENTS).toHaveLength(6);
        for (const { name, provider, greeting, prompt } of AGENTS) {
            expect(seed).toContain(`('${name}', '${provider}', `);
            // Every written call opens with the agent's real greeting
            expect(seed).toContain(`Agent: ${greeting}`);
            expect(prompt.length).toBeGreaterThan(200);
        }
    });

    it('only has phone numbers reserved for fiction, and never a call waiting to be dialed', () => {
        const numbers = seed.match(/\+1\d{6,}/g) ?? [];
        expect(numbers.length).toBeGreaterThan(6);
        for (const number of numbers) expect(number).toMatch(/^\+1\d{3}5550(1\d\d)?$/);
        expect(seed.replace(/^--.*$/gm, '')).not.toContain("'pending'");
    });
});
