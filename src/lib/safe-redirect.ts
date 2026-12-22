/**
 * A next/redirect parameter is only followed if it is a path on this site.
 * Returns '/' for anything else.
 */
export function safeRedirectPath(raw: string | null | undefined): string {
    // Browsers read "\" as "/" and silently drop tabs and newlines, so
    // "/\evil.com" and "/<tab>/evil.com" both leave the site.
    if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\x00-\x1f\x7f]/.test(raw)) {
        return '/';
    }

    // The same tricks percent-encoded (even twice), in case something downstream decodes again
    let decoded = raw;
    for (let i = 0; i < 3; i++) {
        decoded = decoded.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
        if (/^\/[\x00-\x20\x7f]*[/\\]/.test(decoded)) return '/';
    }

    return raw;
}
