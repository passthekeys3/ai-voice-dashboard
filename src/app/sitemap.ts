import type { MetadataRoute } from 'next';
import { getAllPosts } from '@/lib/blog';
import { SOLUTION_LINKS } from '@/lib/marketing/solution-links';
import { COMPARE_LINKS } from '@/lib/marketing/compare-links';

const SITE_URL = 'https://buildvoiceai.com';

/**
 * Only posts carry a "last changed" date, because only they record one. The other pages used to say
 * "changed today" on every deploy, and search engines ignore dates they catch being wrong.
 */
export default function sitemap(): MetadataRoute.Sitemap {
    const posts = getAllPosts();
    const newest = posts.map((post) => post.lastModified).sort().at(-1);

    return [
        { url: SITE_URL, images: [`${SITE_URL}/opengraph-image`] },
        { url: `${SITE_URL}/solutions` },
        ...SOLUTION_LINKS.map(({ slug }) => ({ url: `${SITE_URL}/solutions/${slug}` })),
        ...COMPARE_LINKS.map(({ slug }) => ({ url: `${SITE_URL}/compare/${slug}` })),
        { url: `${SITE_URL}/blog`, lastModified: newest },
        ...posts.map((post) => ({ url: `${SITE_URL}/blog/${post.slug}`, lastModified: post.lastModified })),
        { url: `${SITE_URL}/ai-info` },
        { url: `${SITE_URL}/help/ai-assistants` },
        { url: `${SITE_URL}/privacy` },
        { url: `${SITE_URL}/terms` },
    ];
}
