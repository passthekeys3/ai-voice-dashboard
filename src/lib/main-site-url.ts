const MAIN_SITE = 'https://buildvoiceai.com';

/** Other addresses that serve the same app */
const EXTRA_HOSTS = ['app.buildvoiceai.com', 'www.buildvoiceai.com'];

/** Pages that belong to the public site, not to the signed-in app */
const PUBLIC_SITE_PAGES = ['/landing', '/blog', '/solutions', '/compare', '/ai-info', '/help', '/privacy', '/terms'];

/** Files for search engines and AI crawlers. They all name BuildVoiceAI. */
const CRAWLER_FILES = ['/sitemap.xml', '/robots.txt', '/llms.txt', '/llms-full.txt'];

const isUnder = (pathname: string, paths: string[]) => paths.some(p => pathname === p || pathname.startsWith(`${p}/`));

/**
 * Where a public page lives on the main site, when it was asked for on one of our extra
 * addresses. Null when the request should be served as it is.
 */
export function mainSiteUrl(host: string, pathname: string, search = ''): string | null {
    if (!EXTRA_HOSTS.includes(host.toLowerCase().split(':')[0])) return null;
    const isPublic = pathname === '/' || isUnder(pathname, [...PUBLIC_SITE_PAGES, ...CRAWLER_FILES]);
    return isPublic ? `${MAIN_SITE}${pathname}${search}` : null;
}

/**
 * What an agency's own domain does with a path that would show its clients who we are.
 * Null when the path is fine to serve there.
 */
export function hideOnAgencyDomain(pathname: string): { redirect: string } | { robots: true } | { notFound: true } | null {
    if (pathname === '/robots.txt') return { robots: true };
    if (CRAWLER_FILES.includes(pathname)) return { notFound: true };
    // A login with no account behind it. Not '/', which would send it straight back here.
    if (pathname === '/complete-signup') return { redirect: '/login?error=no_account' };
    // '/' is the login page when signed out and the dashboard or portal when signed in
    if (isUnder(pathname, [...PUBLIC_SITE_PAGES, '/signup'])) return { redirect: '/' };
    return null;
}
