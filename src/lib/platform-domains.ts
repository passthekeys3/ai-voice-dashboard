// Used by proxy.ts, so keep server-only imports out

// Platform domains that should NOT be treated as custom domains
const PLATFORM_DOMAINS = [
    'localhost',
    '127.0.0.1',
    'buildvoiceai.com',
    'vercel.app',
];

// Check if a domain is a platform domain (not a custom domain)
export function isPlatformDomain(hostname: string): boolean {
    const domain = hostname.toLowerCase().split(':')[0]; // Strip port
    return PLATFORM_DOMAINS.some(pd =>
        domain === pd || domain.endsWith(`.${pd}`)
    );
}

// Extract subdomain from hostname
export function getSubdomain(hostname: string): string | null {
    const domain = hostname.split(':')[0]; // Strip port
    const parts = domain.split('.');

    // Need at least 3 parts for a subdomain (sub.domain.tld)
    if (parts.length < 3) return null;

    // For localhost or IP, no subdomain
    if (domain.includes('localhost') || /^\d+\.\d+\.\d+\.\d+$/.test(domain)) {
        return null;
    }

    // Return the first part as subdomain
    return parts[0];
}
