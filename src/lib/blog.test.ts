import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { extractFAQs, getAllPosts, getPostBySlug, searchTitle } from './blog';
import { SOLUTION_LINKS } from './marketing/solution-links';
import { COMPARE_LINKS } from './marketing/compare-links';

const posts = getAllPosts();
const llms = ['llms.txt', 'llms-full.txt'].map((f) => fs.readFileSync(path.join(process.cwd(), 'public', f), 'utf-8'));
const PAGES = new Set([
    ...posts.map((p) => `/blog/${p.slug}`),
    ...SOLUTION_LINKS.map((l) => `/solutions/${l.slug}`),
    ...COMPARE_LINKS.map((l) => `/compare/${l.slug}`),
    '/solutions',
    '/blog',
]);

describe.each(posts.map((p) => [p.slug, p] as const))('blog post %s', (slug, post) => {
    const content = getPostBySlug(slug)!.content;

    it('fits in a search result', () => {
        expect(searchTitle(post).length).toBeLessThanOrEqual(60);
        expect(post.description.length).toBeGreaterThanOrEqual(80);
        expect(post.description.length).toBeLessThanOrEqual(160);
    });

    it('has real dates, in order', () => {
        for (const d of [post.date, post.lastModified]) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(post.lastModified >= post.date).toBe(true);
    });

    it('links only to pages we have', () => {
        const links = [...content.matchAll(/\]\((\/[^)#]*)/g)].map((m) => m[1]);
        expect(links.filter((l) => !PAGES.has(l))).toEqual([]);
    });

    it('has one FAQ section, in plain text for structured data', () => {
        expect(content.match(/^## Frequently Asked Questions$/gm)).toHaveLength(1);
        const faqs = extractFAQs(content);
        expect(faqs.length).toBeGreaterThan(0);
        for (const { answer } of faqs) expect(answer).not.toMatch(/\]\(|\*\*/);
    });

    it('is listed for AI assistants', () => {
        for (const file of llms) expect(file).toContain(`https://buildvoiceai.com/blog/${slug})`);
    });
});

describe('searchTitle', () => {
    it('adds the brand only where it fits, and prefers the short title', () => {
        expect(searchTitle({ title: 'Short title' })).toBe('Short title - BuildVoiceAI');
        expect(searchTitle({ title: 'x'.repeat(55) })).toBe('x'.repeat(55));
        expect(searchTitle({ title: 'x'.repeat(90), seoTitle: 'Short' })).toBe('Short - BuildVoiceAI');
    });
});
