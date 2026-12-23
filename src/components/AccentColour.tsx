import { accentCss } from '@/lib/branding/accent';

/** Puts an agency's accent colour on every button and link of the page it's rendered in */
export function AccentColour({ colour }: { colour: string | undefined }) {
    const css = accentCss(colour);
    return css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null;
}
