import { describe, it, expect } from 'vitest';
import { parseDncText, parseDncArray, MAX_DNC_IMPORT } from './parse';

describe('parseDncText', () => {
    it('reads one number per line with no header', () => {
        const r = parseDncText('(415) 555-0100\n+14155550101\r\n4155550102\n');
        expect(r.phones).toEqual(['+14155550100', '+14155550101', '+14155550102']);
        expect(r.invalid).toEqual([]);
    });

    it('reads the phone column of a CSV with a header', () => {
        const r = parseDncText('name,Phone Number\nAna,"(415) 555-0100"\nBo,+14155550101');
        expect(r.phones).toEqual(['+14155550100', '+14155550101']);
    });

    it('reports invalid rows with their row number and drops duplicates', () => {
        const r = parseDncText('phone\n+14155550100\nnope\n4155550100\n12');
        expect(r.phones).toEqual(['+14155550100']);
        expect(r.duplicates).toBe(1);
        expect(r.invalid).toEqual([{ row: 3, value: 'nope' }, { row: 5, value: '12' }]);
    });

    it('errors on a header row without a phone column', () => {
        const r = parseDncText('name,email\nAna,a@b.co');
        expect(r.headerError).toMatch(/phone column/);
        expect(r.phones).toEqual([]);
    });

    it('handles empty input and a BOM', () => {
        expect(parseDncText('').phones).toEqual([]);
        expect(parseDncText('\uFEFF+14155550100').phones).toEqual(['+14155550100']);
    });

    it('caps the list at 10,000 numbers', () => {
        const lines = Array.from({ length: MAX_DNC_IMPORT + 5 }, (_, i) => `+1415${String(1000000 + i)}`).join('\n');
        const r = parseDncText(lines);
        expect(r.phones).toHaveLength(MAX_DNC_IMPORT);
        expect(r.truncated).toBe(5);
    });
});

describe('parseDncArray', () => {
    it('normalizes, dedupes and flags invalid values, including non-strings', () => {
        const r = parseDncArray(['(415) 555-0100', '+14155550100', 'bad', 5 as unknown as string]);
        expect(r.phones).toEqual(['+14155550100']);
        expect(r.duplicates).toBe(1);
        expect(r.invalid).toHaveLength(1); // empty string is skipped, 'bad' is reported
    });
});
