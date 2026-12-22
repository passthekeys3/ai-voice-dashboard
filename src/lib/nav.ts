/**
 * Whether a menu link is for the page being viewed. A section's home link
 * (`/`, or `/portal` for client users) only matches itself: every other page
 * sits under it.
 */
export function isNavActive(pathname: string, href: string, homeHref: string): boolean {
    if (pathname === href) return true;
    return href !== homeHref && pathname.startsWith(`${href}/`);
}
