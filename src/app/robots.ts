import type { MetadataRoute } from 'next';

const PUBLIC_PATHS = ['/', '/landing', '/blog', '/privacy', '/terms', '/solutions', '/compare', '/ai-info', '/help', '/llms.txt', '/llms-full.txt'];

const AI_CRAWLERS = [
    'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
    'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'Claude-Web',
    'PerplexityBot', 'Perplexity-User',
    'Google-Extended', 'Applebot-Extended',
];

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            // AI assistants and their search crawlers: explicitly welcome on the public pages (AEO/GEO).
            // Named so the intent is clear; they would also match "*" below.
            {
                userAgent: AI_CRAWLERS,
                allow: PUBLIC_PATHS,
                disallow: ['/api/', '/portal', '/onboarding'],
            },
            // Default rule for all other crawlers (Googlebot, Bingbot, etc.)
            {
                userAgent: '*',
                allow: PUBLIC_PATHS,
                disallow: [
                    '/agents',
                    '/calls',
                    '/analytics',
                    '/settings',
                    '/clients',
                    '/portal',
                    '/api/',
                    '/onboarding',
                    '/billing',
                    '/experiments',
                    '/testing',
                    '/workflows',
                    '/live',
                    '/phone-numbers',
                    '/scheduled-calls',
                    '/insights',
                    '/agent-builder',
                    '/integrations',
                ],
            },
        ],
        sitemap: 'https://buildvoiceai.com/sitemap.xml',
        host: 'https://buildvoiceai.com',
    };
}

// Note: llms.txt and llms-full.txt are served from /public for AI discoverability
// https://buildvoiceai.com/llms.txt (summary)
// https://buildvoiceai.com/llms-full.txt (comprehensive reference)
