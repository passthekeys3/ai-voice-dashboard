/**
 * Agency-supplied CSS for the client portal (white-label styling, like
 * ChatDash's "custom client dashboard CSS"). It is rendered inside a <style>
 * tag on the agency's own portal, so it must not be able to close that tag,
 * load remote stylesheets or run script-like constructs.
 */

export const MAX_CUSTOM_CSS_LENGTH = 10_000;

const BLOCKED: { pattern: RegExp; reason: string }[] = [
    { pattern: /</, reason: 'HTML characters (<) are not allowed in custom CSS' },
    { pattern: /@import/i, reason: '@import is not allowed; paste the CSS itself' },
    { pattern: /expression\s*\(/i, reason: 'expression() is not allowed' },
    { pattern: /javascript\s*:/i, reason: 'javascript: URLs are not allowed' },
    { pattern: /-moz-binding|behavior\s*:/i, reason: 'Bindings are not allowed' },
    { pattern: /\\/, reason: 'Backslash escapes are not allowed in custom CSS' },
];

/** Returns the CSS to store (trimmed), or an error message. */
export function validateCustomCss(input: unknown): { css: string } | { error: string } {
    if (input === undefined || input === null || input === '') return { css: '' };
    if (typeof input !== 'string') return { error: 'Custom CSS must be text' };
    const css = input.trim();
    if (css.length > MAX_CUSTOM_CSS_LENGTH) {
        return { error: `Custom CSS must be ${MAX_CUSTOM_CSS_LENGTH.toLocaleString('en-US')} characters or fewer` };
    }
    for (const { pattern, reason } of BLOCKED) {
        if (pattern.test(css)) return { error: reason };
    }
    // url(...) may only point at https:// or an inline image
    const urls = css.match(/url\s*\(([^)]*)\)/gi) ?? [];
    for (const u of urls) {
        const inner = u.replace(/^url\s*\(/i, '').replace(/\)$/, '').trim().replace(/^['"]|['"]$/g, '');
        if (!/^https:\/\//i.test(inner) && !/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(inner)) {
            return { error: 'url() must point to an https:// address or a data:image' };
        }
    }
    return { css };
}

/** CSS safe to render, or '' if what is stored no longer passes the checks. */
export function renderableCustomCss(input: unknown): string {
    const result = validateCustomCss(input);
    return 'css' in result ? result.css : '';
}
