/**
 * Whether a menu link is for the page being viewed. A section's home link
 * (`/`, or `/portal` for client users) only matches itself: every other page
 * sits under it.
 */
export function isNavActive(pathname: string, href: string, homeHref: string): boolean {
    if (pathname === href) return true;
    return href !== homeHref && pathname.startsWith(`${href}/`);
}

export interface SectionTab {
    label: string;
    href: string;
}

/** Pages that share one menu entry. Each shows these as tabs, so none gets lost. */
export const SECTIONS = {
    testing: [
        { label: 'Test suites', href: '/testing' },
        { label: 'Experiments', href: '/experiments' },
    ],
    outbound: [
        { label: 'Campaigns', href: '/campaigns' },
        { label: 'Scheduled calls', href: '/scheduled-calls' },
        { label: 'Calling hours', href: '/calling-hours' },
        { label: 'Do-not-call list', href: '/do-not-call' },
    ],
    analytics: [
        { label: 'Numbers', href: '/analytics' },
        { label: 'Conversations', href: '/insights' },
    ],
} satisfies Record<string, SectionTab[]>;
