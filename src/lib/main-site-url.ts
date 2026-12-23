const MAIN_SITE = 'https://buildvoiceai.com';

/** Other addresses that serve the same app */
const EXTRA_HOSTS = ['app.buildvoiceai.com', 'www.buildvoiceai.com'];

/** Pages and files that belong to the public site, not to the signed-in app */
const PUBLIC_SITE_PATHS = [
    '/landing', '/blog', '/solutions', '/compare', '/ai-info', '/help', '/privacy', '/terms',
    '/sitemap.xml', '/robots.txt', '/llms.txt', '/llms-full.txt',
];

/**
 * Where a public page lives on the main site, when it was asked for on one of our extra
 * addresses. Null when the request should be served as it is.
 */
export function mainSiteUrl(host: string, pathname: string, search = ''): string | null {
    if (!EXTRA_HOSTS.includes(host.toLowerCase().split(':')[0])) return null;
    const isPublic = pathname === '/' || PUBLIC_SITE_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`));
    return isPublic ? `${MAIN_SITE}${pathname}${search}` : null;
}
