import { describe, it, expect } from 'vitest';
import { isNavActive } from './nav';

describe('isNavActive', () => {
    it('matches the page and the pages under it', () => {
        expect(isNavActive('/agents', '/agents', '/')).toBe(true);
        expect(isNavActive('/agents/abc', '/agents', '/')).toBe(true);
        expect(isNavActive('/agent-builder', '/agents', '/')).toBe(false);
    });

    it('does not light up Dashboard on every client portal page', () => {
        expect(isNavActive('/portal', '/portal', '/portal')).toBe(true);
        expect(isNavActive('/portal/calls', '/portal', '/portal')).toBe(false);
        expect(isNavActive('/portal/calls', '/portal/calls', '/portal')).toBe(true);
    });

    it('does not light up Dashboard on every agency page', () => {
        expect(isNavActive('/', '/', '/')).toBe(true);
        expect(isNavActive('/calls', '/', '/')).toBe(false);
    });
});
