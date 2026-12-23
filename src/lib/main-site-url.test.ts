import { describe, expect, it } from 'vitest';
import { hideOnAgencyDomain, mainSiteUrl } from './main-site-url';

describe('mainSiteUrl', () => {
    it('sends public pages on app. and www. to the main address', () => {
        expect(mainSiteUrl('app.buildvoiceai.com', '/blog/vapi-vs-retell')).toBe('https://buildvoiceai.com/blog/vapi-vs-retell');
        expect(mainSiteUrl('WWW.buildvoiceai.com:443', '/')).toBe('https://buildvoiceai.com/');
        expect(mainSiteUrl('www.buildvoiceai.com', '/sitemap.xml')).toBe('https://buildvoiceai.com/sitemap.xml');
    });

    it('keeps the query, such as campaign tags', () => {
        expect(mainSiteUrl('www.buildvoiceai.com', '/compare/vapify', '?utm_source=x')).toBe('https://buildvoiceai.com/compare/vapify?utm_source=x');
    });

    it('leaves the app, sign-in and incoming connections where they are', () => {
        for (const path of ['/login', '/signup', '/calls', '/portal', '/callback', '/api/webhooks/retell', '/api/mcp', '/widget/abc', '/helpful']) {
            expect(mainSiteUrl('app.buildvoiceai.com', path)).toBeNull();
        }
    });

    it('leaves the main site, agency addresses and custom domains alone', () => {
        for (const host of ['buildvoiceai.com', 'docs.buildvoiceai.com', 'acme.buildvoiceai.com', 'voice.example.com', 'app.buildvoiceai.com.example.com', 'localhost:3000']) {
            expect(mainSiteUrl(host, '/blog')).toBeNull();
        }
    });
});

describe('hideOnAgencyDomain', () => {
    it.each(['/landing', '/blog', '/blog/vapi-vs-retell', '/compare/vapify', '/solutions/dental', '/ai-info', '/help/ai-assistants', '/privacy', '/terms', '/signup'])('sends %s to the agency\'s own start page', (path) => {
        expect(hideOnAgencyDomain(path)).toEqual({ redirect: '/' });
    });

    it('explains itself to a login with no account, without looping through /', () => {
        expect(hideOnAgencyDomain('/complete-signup')).toEqual({ redirect: '/login?error=no_account' });
    });

    it('does not give crawlers the files that name us', () => {
        expect(hideOnAgencyDomain('/robots.txt')).toEqual({ robots: true });
        for (const path of ['/sitemap.xml', '/llms.txt', '/llms-full.txt']) expect(hideOnAgencyDomain(path)).toEqual({ notFound: true });
    });

    it.each(['/', '/login', '/forgot-password', '/reset-password', '/confirm', '/callback', '/portal', '/portal/calls', '/calls', '/widget/abc', '/report-unsubscribe', '/confirm-email-change', '/api/auth/signup', '/api/webhooks/retell', '/manifest.webmanifest'])('serves %s as usual', (path) => {
        expect(hideOnAgencyDomain(path)).toBeNull();
    });
});
