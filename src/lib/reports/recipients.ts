import { EMAIL } from '@/lib/email/white-label';

export const MAX_REPORT_RECIPIENTS = 10;

/**
 * Split a pasted list (commas, spaces, newlines, semicolons) into lower-cased,
 * de-duplicated addresses, separating the ones that are not valid emails.
 */
export function normalizeRecipients(input: string | string[]): { valid: string[]; invalid: string[] } {
    const parts = (Array.isArray(input) ? input : [input])
        .flatMap((s) => String(s).split(/[\s,;]+/))
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

    const valid: string[] = [];
    const invalid: string[] = [];
    for (const p of new Set(parts)) {
        (EMAIL.test(p) && p.length <= 254 ? valid : invalid).push(p);
    }
    return { valid, invalid };
}
