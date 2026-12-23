import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import readingTime from 'reading-time';

const CONTENT_DIR = path.join(process.cwd(), 'src/content/blog');

export interface PostMeta {
    slug: string;
    title: string;
    /** Shorter title for search results, when `title` is too long for one */
    seoTitle?: string;
    description: string;
    date: string;
    lastModified: string;
    author: string;
    tags: string[];
    readingTime: string;
}

export interface FAQItem {
    question: string;
    answer: string;
}

export interface Post extends PostMeta {
    content: string;
}

export function getAllPosts(): PostMeta[] {
    if (!fs.existsSync(CONTENT_DIR)) return [];

    const files = fs.readdirSync(CONTENT_DIR).filter((f) => f.endsWith('.mdx'));

    const posts = files.map((filename) => {
        const slug = filename.replace(/\.mdx$/, '');
        const filePath = path.join(CONTENT_DIR, filename);
        const fileContent = fs.readFileSync(filePath, 'utf-8');
        const { data, content } = matter(fileContent);
        const stats = readingTime(content);

        return {
            slug,
            title: data.title || slug,
            seoTitle: data.seoTitle,
            description: data.description || '',
            date: data.date || '',
            lastModified: data.lastModified || data.date || '',
            author: data.author || 'BuildVoiceAI Team',
            tags: data.tags || [],
            readingTime: stats.text,
        };
    });

    return posts.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

export function getPostBySlug(slug: string): Post | null {
    const filePath = path.join(CONTENT_DIR, `${slug}.mdx`);
    if (!fs.existsSync(filePath)) return null;

    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const { data, content } = matter(fileContent);
    const stats = readingTime(content);

    return {
        slug,
        title: data.title || slug,
        seoTitle: data.seoTitle,
        description: data.description || '',
        date: data.date || '',
        lastModified: data.lastModified || data.date || '',
        author: data.author || 'BuildVoiceAI Team',
        tags: data.tags || [],
        readingTime: stats.text,
        content,
    };
}

/** Search results cut titles at about 60 characters, so the brand is added only where it fits. */
export function searchTitle({ title, seoTitle }: Pick<PostMeta, 'title' | 'seoTitle'>): string {
    const base = seoTitle || title;
    const branded = `${base} - BuildVoiceAI`;
    return branded.length <= 60 ? branded : base;
}

/** Plain text for structured data: drops link targets, bold and code marks. */
function stripMarkdown(text: string): string {
    return text
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1');
}

/** Extract FAQ Q&A pairs from MDX content (looks for ### headings under ## Frequently Asked Questions) */
export function extractFAQs(content: string): FAQItem[] {
    const faqSection = content.split(/^## Frequently Asked Questions\s*$/m)[1];
    if (!faqSection) return [];

    const faqs: FAQItem[] = [];
    const blocks = faqSection.split(/^### /m).filter(Boolean);

    for (const block of blocks) {
        const lines = block.trim().split('\n');
        const question = lines[0]?.trim();
        if (!question) continue;
        // Stop if we hit another h2 section
        if (question.startsWith('## ')) break;
        const answer = lines
            .slice(1)
            .join('\n')
            .trim()
            .split(/^## /m)[0]
            .trim();
        if (answer) {
            faqs.push({ question, answer: stripMarkdown(answer) });
        }
    }

    return faqs;
}

export function getRelatedPosts(currentSlug: string, tags: string[], count = 3): PostMeta[] {
    const all = getAllPosts().filter((p) => p.slug !== currentSlug);
    // Score by shared tags
    const scored = all.map((post) => ({
        post,
        score: post.tags.filter((t) => tags.includes(t)).length,
    }));
    scored.sort((a, b) => b.score - a.score || new Date(b.post.date).getTime() - new Date(a.post.date).getTime());
    return scored.slice(0, count).map((s) => s.post);
}

export function getAllSlugs(): string[] {
    if (!fs.existsSync(CONTENT_DIR)) return [];
    return fs
        .readdirSync(CONTENT_DIR)
        .filter((f) => f.endsWith('.mdx'))
        .map((f) => f.replace(/\.mdx$/, ''));
}
