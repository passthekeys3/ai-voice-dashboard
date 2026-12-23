import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanIntent, forgetIntent, MAX_INTENT_PROMPT, planFromSearch, planHref, readIntent, rememberIntent } from './signup-intent';

describe('cleanIntent', () => {
    it('keeps a described agent and a valid plan, and drops everything else', () => {
        expect(cleanIntent({
            builder_prompt: '  A dental receptionist ',
            plan_choice: { tier: 'growth', interval: 'yearly', planType: 'managed', price: 1 },
            role: 'agency_admin',
        })).toEqual({
            builder_prompt: 'A dental receptionist',
            plan_choice: { tier: 'growth', interval: 'yearly', planType: 'managed' },
        });
    });

    it('returns nothing for bad input', () => {
        for (const bad of [null, undefined, 'x', 5, [], { builder_prompt: '  ' }, { builder_prompt: {} }, { plan_choice: { tier: 'free' } }, { plan_choice: 'growth' }]) {
            expect(cleanIntent(bad)).toEqual({});
        }
    });

    it('caps the description', () => {
        expect(cleanIntent({ builder_prompt: 'a'.repeat(5000) }).builder_prompt).toHaveLength(MAX_INTENT_PROMPT);
    });
});

describe('plan links', () => {
    it('round-trips every choice', () => {
        for (const tier of ['starter', 'growth', 'agency'] as const) {
            for (const interval of ['monthly', 'yearly'] as const) {
                for (const planType of ['self_service', 'managed'] as const) {
                    const choice = { tier, interval, planType };
                    expect(planFromSearch(planHref(choice).split('?')[1])).toEqual(choice);
                }
            }
        }
    });

    it('ignores a missing or unknown plan', () => {
        expect(planFromSearch('')).toBeUndefined();
        expect(planFromSearch('?plan=enterprise')).toBeUndefined();
    });
});

describe('stored intent', () => {
    beforeEach(() => {
        const data = new Map<string, string>();
        vi.stubGlobal('sessionStorage', {
            getItem: (k: string) => data.get(k) ?? null,
            setItem: (k: string, v: string) => void data.set(k, v),
            removeItem: (k: string) => void data.delete(k),
        });
    });

    it('merges updates and forgets on request', () => {
        rememberIntent({ builder_prompt: 'A receptionist' });
        rememberIntent({ plan_choice: { tier: 'starter', interval: 'monthly', planType: 'self_service' } });
        expect(readIntent().builder_prompt).toBe('A receptionist');
        expect(readIntent().plan_choice?.tier).toBe('starter');
        rememberIntent({ builder_prompt: undefined });
        expect(readIntent().builder_prompt).toBeUndefined();
        forgetIntent();
        expect(readIntent()).toEqual({});
    });

    it('survives blocked or corrupt storage', () => {
        vi.stubGlobal('sessionStorage', { getItem: () => '{nope', setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } });
        expect(readIntent()).toEqual({});
        expect(() => { rememberIntent({ builder_prompt: 'x' }); forgetIntent(); }).not.toThrow();
    });
});
