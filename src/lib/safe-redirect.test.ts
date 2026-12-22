import { describe, it, expect } from 'vitest';
import { safeRedirectPath } from './safe-redirect';

describe('safeRedirectPath', () => {
    it.each(['/', '/portal', '/clients/abc?tab=calls#top', '/calls?q=a%5Cb', '/search?next=%2Fportal'])('keeps %s', (path) => {
        expect(safeRedirectPath(path)).toBe(path);
    });

    it.each([
        null,
        '',
        'portal',
        'https://evil.com',
        'javascript:alert(1)',
        ' //evil.com',
        '//evil.com',
        '/\\evil.com',
        '\\\\evil.com',
        '/\t/evil.com',
        '/\n/evil.com',
        '/\r\\evil.com',
        '/%2Fevil.com',
        '/%5Cevil.com',
        '/%09/evil.com',
        '/%252Fevil.com',
    ])('rejects %j', (path) => {
        expect(safeRedirectPath(path)).toBe('/');
    });
});
