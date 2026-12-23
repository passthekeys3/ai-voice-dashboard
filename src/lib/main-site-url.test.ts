import { describe, expect, it } from 'vitest';
import { mainSiteUrl } from './main-site-url';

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
