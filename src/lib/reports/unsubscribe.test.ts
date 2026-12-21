import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { unsubscribeToken, unsubscribeUrls, verifyUnsubscribeToken } from './unsubscribe';

const CLIENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OTHER_CLIENT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

beforeEach(() => { vi.stubEnv('ENCRYPTION_KEY', 'test-key-for-unsubscribe-tokens'); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('unsubscribe tokens', () => {
    it('round-trips', () => {
        const t = unsubscribeToken(CLIENT, 'bob@x.com');
        expect(t).toMatch(/^[0-9a-f]{64}$/);
        expect(verifyUnsubscribeToken(CLIENT, 'bob@x.com', t)).toBe(true);
    });

    it('ignores email case', () => {
        const t = unsubscribeToken(CLIENT, 'Bob@X.com');
        expect(verifyUnsubscribeToken(CLIENT, 'bob@x.COM', t)).toBe(true);
    });

    it('rejects a tampered token', () => {
        const t = unsubscribeToken(CLIENT, 'bob@x.com');
        const flipped = (t[0] === 'a' ? 'b' : 'a') + t.slice(1);
        expect(verifyUnsubscribeToken(CLIENT, 'bob@x.com', flipped)).toBe(false);
    });

    it('rejects a token for another client or address', () => {
        const t = unsubscribeToken(CLIENT, 'bob@x.com');
        expect(verifyUnsubscribeToken(OTHER_CLIENT, 'bob@x.com', t)).toBe(false);
        expect(verifyUnsubscribeToken(CLIENT, 'eve@x.com', t)).toBe(false);
    });

    it('rejects malformed, short and empty tokens without throwing', () => {
        for (const bad of ['', 'abc', 'zz'.repeat(32), unsubscribeToken(CLIENT, 'bob@x.com').slice(0, 63), 'a'.repeat(65)]) {
            expect(verifyUnsubscribeToken(CLIENT, 'bob@x.com', bad)).toBe(false);
        }
        expect(verifyUnsubscribeToken(CLIENT, 'bob@x.com', undefined as unknown as string)).toBe(false);
    });

    it('throws a clear error when the key is missing, and never verifies', () => {
        const t = unsubscribeToken(CLIENT, 'bob@x.com');
        vi.stubEnv('ENCRYPTION_KEY', '');
        expect(() => unsubscribeToken(CLIENT, 'bob@x.com')).toThrow(/ENCRYPTION_KEY/);
        expect(() => unsubscribeUrls('https://portal.acme.io', CLIENT, 'bob@x.com')).toThrow(/ENCRYPTION_KEY/);
        expect(verifyUnsubscribeToken(CLIENT, 'bob@x.com', t)).toBe(false);
    });
});

describe('unsubscribeUrls', () => {
    it('builds URL-encoded page and one-click links on the portal', () => {
        const { pageUrl, oneClickUrl } = unsubscribeUrls('https://portal.acme.io/', CLIENT, 'bob+tag@x.com');
        const token = unsubscribeToken(CLIENT, 'bob+tag@x.com');
        expect(pageUrl).toBe(`https://portal.acme.io/report-unsubscribe?c=${CLIENT}&e=bob%2Btag%40x.com&t=${token}`);
        expect(oneClickUrl).toBe(`https://portal.acme.io/api/reports/unsubscribe?c=${CLIENT}&e=bob%2Btag%40x.com&t=${token}`);
    });
});
