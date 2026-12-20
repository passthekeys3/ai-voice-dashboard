import { describe, it, expect } from 'vitest';
import { validateCustomCss, renderableCustomCss, MAX_CUSTOM_CSS_LENGTH } from './custom-css';

describe('validateCustomCss', () => {
    it('accepts ordinary CSS and https or data-image urls', () => {
        const css = `.portal-card { border-radius: 16px; } body { background: url("https://cdn.acme.io/bg.png"); } .x{background:url(data:image/png;base64,AAAA)}`;
        expect(validateCustomCss(css)).toEqual({ css });
    });

    it('treats empty values as no CSS', () => {
        expect(validateCustomCss('')).toEqual({ css: '' });
        expect(validateCustomCss(null)).toEqual({ css: '' });
    });

    it.each([
        ['</style><script>alert(1)</script>', /HTML/],
        ['@import url(https://evil.com/a.css);', /@import/],
        ['a{width:expression(alert(1))}', /expression/],
        ['a{background:url(javascript:alert(1))}', /javascript/],
        ['a{background:url(http://plain.example/x.png)}', /https/],
        ['a{content:"\\3c/style"}', /Backslash/],
        ['a{-moz-binding:url(https://x/y.xml)}', /Bindings/],
    ])('rejects %s', (css, reason) => {
        const result = validateCustomCss(css);
        expect('error' in result && result.error).toMatch(reason);
    });

    it('rejects non-strings and oversize input', () => {
        expect(validateCustomCss(42)).toEqual({ error: 'Custom CSS must be text' });
        expect('error' in validateCustomCss('a{}'.repeat(MAX_CUSTOM_CSS_LENGTH))).toBe(true);
    });
});

describe('renderableCustomCss', () => {
    it('drops stored CSS that fails the checks', () => {
        expect(renderableCustomCss('</style>')).toBe('');
        expect(renderableCustomCss(' a{color:red} ')).toBe('a{color:red}');
    });
});
