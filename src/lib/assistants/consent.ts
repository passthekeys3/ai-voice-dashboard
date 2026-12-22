/** Checks and wording for the page where a user approves an AI assistant. */

/** Supabase puts this ID straight into a request path, so nothing but its own format may pass. */
export function isAuthorizationId(value: unknown): value is string {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/** Apps choose their own name, so tidy it: no invisible or text-reversing characters, no walls of text. */
export function appName(name: string | null | undefined): string {
    const clean = (name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
    if (!clean) return 'An unnamed app';
    return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
}

const UNSAFE_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:'];

/**
 * Where the user is sent after deciding. Unlike the app's name, this can't be made up: it is
 * where the access really goes. Null when it is not somewhere we should send anyone.
 */
export function describeDestination(redirectUri: string): string | null {
    let url: URL;
    try {
        url = new URL(redirectUri);
    } catch {
        return null;
    }
    if (UNSAFE_SCHEMES.includes(url.protocol)) return null;
    const onThisDevice = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol === 'http:') return onThisDevice ? 'an app on this device' : null;
    if (url.protocol === 'https:') return onThisDevice ? 'an app on this device' : url.host;
    return `an app on this device (${url.protocol.slice(0, -1)})`;
}
