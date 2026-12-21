import { describe, it, expect } from 'vitest';
import { sanitizeExtractedData, getExtractedFromMetadata, extractedToString } from './extracted';

describe('sanitizeExtractedData', () => {
    it('keeps strings, numbers and booleans', () => {
        expect(sanitizeExtractedData({ a: 'x', b: 2, c: false })).toEqual({ a: 'x', b: 2, c: false });
    });

    it('trims and caps strings at 1000 chars', () => {
        const out = sanitizeExtractedData({ name: '  Ann  ', long: 'y'.repeat(2000) });
        expect(out.name).toBe('Ann');
        expect((out.long as string).length).toBe(1000);
    });

    it('drops invalid keys', () => {
        const out = sanitizeExtractedData({ 'bad key': 1, 'a.b': 1, '': 1, ['k'.repeat(65)]: 1, ok_1: 1 });
        expect(out).toEqual({ ok_1: 1 });
    });

    it('drops objects, arrays, null, non-finite numbers', () => {
        const out = sanitizeExtractedData({ o: { x: 1 }, arr: [1], n: null, inf: Infinity, nan: NaN, u: undefined, keep: 'v' });
        expect(out).toEqual({ keep: 'v' });
    });

    it('returns {} for non-objects', () => {
        expect(sanitizeExtractedData(null)).toEqual({});
        expect(sanitizeExtractedData('str')).toEqual({});
        expect(sanitizeExtractedData([1])).toEqual({});
    });

    it('does not allow prototype pollution via __proto__', () => {
        const out = sanitizeExtractedData(JSON.parse('{"__proto__":"x","a":"b"}'));
        expect(Object.keys(out)).toEqual(['a']);
    });
});

describe('getExtractedFromMetadata / extractedToString', () => {
    it('reads metadata.extracted', () => {
        expect(getExtractedFromMetadata({ transfers: [], extracted: { a: 1 } })).toEqual({ a: 1 });
        expect(getExtractedFromMetadata(null)).toEqual({});
    });
    it('stringifies and defaults to empty', () => {
        expect(extractedToString({ a: true, n: 0 }, 'a')).toBe('true');
        expect(extractedToString({ n: 0 }, 'n')).toBe('0');
        expect(extractedToString({}, 'missing')).toBe('');
        expect(extractedToString({}, 'constructor')).toBe('');
        expect(extractedToString(undefined, 'a')).toBe('');
    });
});
