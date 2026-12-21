import { describe, it, expect } from 'vitest';
import { MAX_REPORT_RECIPIENTS, normalizeRecipients } from './recipients';

describe('normalizeRecipients', () => {
    it('splits on commas, whitespace and newlines', () => {
        const r = normalizeRecipients('a@x.com, b@x.com\nc@x.com  d@x.com,\r\n e@x.com');
        expect(r.valid).toEqual(['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com', 'e@x.com']);
        expect(r.invalid).toEqual([]);
    });

    it('accepts arrays, lower-cases and de-duplicates', () => {
        const r = normalizeRecipients(['Bob@Example.com', 'bob@example.com', ' alice@example.com ']);
        expect(r.valid).toEqual(['bob@example.com', 'alice@example.com']);
    });

    it('separates invalid addresses', () => {
        const r = normalizeRecipients('good@x.com nope not@valid @x.com a@b');
        expect(r.valid).toEqual(['good@x.com']);
        expect(r.invalid).toEqual(['nope', 'not@valid', '@x.com', 'a@b']);
    });

    it('handles empty input', () => {
        expect(normalizeRecipients('  \n ')).toEqual({ valid: [], invalid: [] });
        expect(normalizeRecipients([])).toEqual({ valid: [], invalid: [] });
    });

    it('does not cap the list itself; callers compare against the exported maximum', () => {
        expect(MAX_REPORT_RECIPIENTS).toBe(10);
        const many = Array.from({ length: 12 }, (_, i) => `u${i}@x.com`);
        expect(normalizeRecipients(many).valid).toHaveLength(12);
    });
});
