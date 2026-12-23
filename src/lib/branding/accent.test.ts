import { describe, expect, it } from 'vitest';
import { accentColours, accentCss, contrast } from './accent';

describe('accent colour', () => {
    it.each([undefined, null, '', 'red', '#fff', '#12345g', 7, '#3b82f6}</style><script>'])(
        'leaves the standard buttons alone for %s', (value) => {
            expect(accentColours(value)).toBeNull();
            expect(accentCss(value)).toBeNull();
        },
    );

    it('uses the exact colour chosen when it can be seen', () => {
        expect(accentColours('#0042aa')?.light).toEqual({ button: '#0042aa', buttonText: '#ffffff', link: '#0042aa' });
        expect(accentColours('#facc15')?.light).toMatchObject({ button: '#facc15', buttonText: '#0a0a0a' });
        expect(accentColours('#3b82f6')?.dark).toMatchObject({ button: '#3b82f6', buttonText: '#ffffff' });
    });

    it.each(['#ffffff', '#000000', '#0f172a', '#0042aa', '#3b82f6', '#facc15', '#22c55e', '#ef4444', '#f97316', '#808080', '#ff00ff', '#1d293d'])(
        'stays readable in light and dark mode for %s', (accent) => {
            const { light, dark } = accentColours(accent)!;
            for (const [shade, page] of [[light, '#f8fafc'], [dark, '#1d293d']] as const) {
                expect(contrast(shade.button, page)).toBeGreaterThanOrEqual(1.3);
                expect(contrast(shade.button, shade.buttonText)).toBeGreaterThanOrEqual(3.5);
                expect(contrast(shade.link, page)).toBeGreaterThanOrEqual(4.5);
            }
        },
    );

    it('covers both themes', () => {
        const css = accentCss('#0042aa')!;
        expect(css).toContain(':root{--primary:#0042aa;--primary-foreground:#ffffff;');
        expect(css).toContain('.dark{--primary:');
    });
});
