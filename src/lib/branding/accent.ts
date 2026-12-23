import { HEX_COLOR_PATTERN } from '@/lib/validation';

/** The standard button colour, shown in the picker until an agency chooses its own */
export const STANDARD_BUTTON = '#171717';

const WHITE = '#ffffff';
const NEAR_BLACK = '#0a0a0a';
// The least forgiving backgrounds buttons and links sit on: the page in light mode, muted panels in dark
const LIGHT_PAGE = '#f8fafc';
const DARK_PANEL = '#1d293d';

type Rgb = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const format = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;

function luminance(hex: string): number {
    const [r, g, b] = parse(hex).map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21 */
export function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

/** The colour itself if it stands out enough, else the nearest shade of it that does */
function standOut(colour: string, background: string, ratio: number): string {
    const target = parse(luminance(background) > 0.5 ? NEAR_BLACK : WHITE);
    const from = parse(colour);
    for (let step = 0; step <= 20; step++) {
        const shade = format(from.map((c, i) => c + (target[i] - c) * (step / 20)) as Rgb);
        if (contrast(shade, background) >= ratio) return shade;
    }
    return format(target);
}

const textOn = (fill: string) => (contrast(fill, WHITE) >= 3.5 ? WHITE : NEAR_BLACK);

function shades(accent: string, background: string) {
    const button = standOut(accent, background, 1.3);
    return { button, buttonText: textOn(button), link: standOut(accent, background, 4.5) };
}

/** Button and link colours for an agency's accent, or null if it hasn't chosen a valid one */
export function accentColours(accent: unknown) {
    if (typeof accent !== 'string' || !HEX_COLOR_PATTERN.test(accent)) return null;
    return { light: shades(accent, LIGHT_PAGE), dark: shades(accent, DARK_PANEL) };
}

/**
 * Set on the root so dialogs and menus, which render outside the page, get it too. The selectors
 * match globals.css, and win by coming later, so an agency's own portal CSS can still override them.
 */
export function accentCss(accent: unknown): string | null {
    const colours = accentColours(accent);
    if (!colours) return null;
    const rule = (selector: string, c: typeof colours.light) =>
        `${selector}{--primary:${c.button};--primary-foreground:${c.buttonText};--primary-text:${c.link}}`;
    return rule(':root', colours.light) + rule('.dark', colours.dark);
}
