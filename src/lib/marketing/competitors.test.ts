import { describe, it, expect } from 'vitest';
import { CHATDASH } from './competitors';

describe('competitor data', () => {
    it('has a valid as-of date and sources', () => {
        expect(CHATDASH.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(Number.isNaN(Date.parse(CHATDASH.asOf))).toBe(false);
        expect(CHATDASH.sources.length).toBeGreaterThan(0);
        for (const s of CHATDASH.sources) expect(s.url).toMatch(/^https:\/\//);
    });

    it('lists plans in ascending price and client order', () => {
        for (let i = 1; i < CHATDASH.plans.length; i++) {
            expect(CHATDASH.plans[i].yearlyPrice).toBeGreaterThan(CHATDASH.plans[i - 1].yearlyPrice);
            expect(CHATDASH.plans[i].clients).toBeGreaterThanOrEqual(CHATDASH.plans[i - 1].clients);
        }
    });
});
