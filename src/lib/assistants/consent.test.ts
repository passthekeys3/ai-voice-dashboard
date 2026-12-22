import { describe, expect, it } from 'vitest';
import { appName, describeDestination, isAuthorizationId } from './consent';

describe('isAuthorizationId', () => {
    it('accepts what Supabase generates', () => {
        expect(isAuthorizationId('aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE')).toBe(true);
    });
    it.each(['', '../../user', 'abc/../../logout', 'abc?x=1', 'abc#', 'a b', '%2e%2e', 'a'.repeat(129), undefined, ['abc']])('refuses %j', (id) => {
        expect(isAuthorizationId(id)).toBe(false);
    });
});

describe('appName', () => {
    it('keeps ordinary names', () => expect(appName('  Claude  ')).toBe('Claude'));
    it('names apps that did not', () => {
        expect(appName('')).toBe('An unnamed app');
        expect(appName(undefined)).toBe('An unnamed app');
        expect(appName('\u200b\u202e')).toBe('An unnamed app');
    });
    it('drops hidden and text-reversing characters', () => expect(appName('Cla\u202eude\u200b\n')).toBe('Claude'));
    it('cuts long names', () => expect(appName('x'.repeat(200))).toHaveLength(61));
});

describe('describeDestination', () => {
    it.each([
        ['https://claude.ai/api/mcp/auth_callback', 'claude.ai'],
        ['https://claude.ai@evil.test/callback', 'evil.test'],
        ['https://evil.test:8443/claude.ai', 'evil.test:8443'],
        ['http://localhost:3334/callback', 'an app on this device'],
        ['http://127.0.0.1:9/cb', 'an app on this device'],
        ['cursor://anysphere.cursor-mcp/oauth/callback', 'an app on this device (cursor)'],
    ])('%s goes to %s', (uri, label) => expect(describeDestination(uri)).toBe(label));

    it.each(['javascript:alert(1)', 'JavaScript://claude.ai/%0aalert(1)', 'data:text/html,x', 'http://evil.test/cb', 'not a url', ''])('refuses %j', (uri) => {
        expect(describeDestination(uri)).toBeNull();
    });
});
