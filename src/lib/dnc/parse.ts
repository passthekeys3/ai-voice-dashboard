/**
 * Parse a pasted list or CSV of phone numbers for the do-not-call list.
 * Pure: shared by the browser (preview) and the API (authoritative validation).
 */

import { normalizePhoneToE164 } from '@/lib/validation/phone';
import { parseCsv, toVariableKey, PHONE_HEADERS } from '@/lib/campaigns/contacts';

export const MAX_DNC_IMPORT = 10_000;

export interface DncParseIssue {
    row: number; // 1-based line/row in the source
    value: string;
}

export interface DncParseResult {
    phones: string[];
    invalid: DncParseIssue[];
    duplicates: number;
    truncated: number;
    headerError?: string;
}

/** Normalize a list of raw values (no header handling). */
export function normalizePhoneList(values: { value: string; row: number }[]): DncParseResult {
    const phones: string[] = [];
    const invalid: DncParseIssue[] = [];
    const seen = new Set<string>();
    let duplicates = 0;
    let truncated = 0;

    for (const { value, row } of values) {
        const raw = value.trim();
        if (!raw) continue;
        const normalized = normalizePhoneToE164(raw);
        if ('error' in normalized) {
            invalid.push({ row, value: raw.slice(0, 30) });
            continue;
        }
        if (seen.has(normalized.phone)) {
            duplicates++;
            continue;
        }
        if (phones.length >= MAX_DNC_IMPORT) {
            truncated++;
            continue;
        }
        seen.add(normalized.phone);
        phones.push(normalized.phone);
    }
    return { phones, invalid, duplicates, truncated };
}

/**
 * Parse pasted text or CSV. Either one number per line with no header, or a CSV whose
 * first row is a header containing a phone column (phone, phone_number, number, ...).
 */
export function parseDncText(text: string): DncParseResult {
    const rows = parseCsv(text);
    if (rows.length === 0) return { phones: [], invalid: [], duplicates: 0, truncated: 0 };

    const headers = rows[0].map((h) => toVariableKey(h));
    const phoneIdx = headers.findIndex((h) => PHONE_HEADERS.includes(h));

    if (phoneIdx >= 0) {
        return normalizePhoneList(
            rows.slice(1).map((cells, i) => ({ value: cells[phoneIdx] ?? '', row: i + 2 })),
        );
    }

    // No header: the first column of every row is the number. A header row that has
    // several columns but no phone column is an error rather than a list of "invalid" names.
    const looksLikeHeader = rows[0].length > 1 && rows[0].every((c) => /[a-z]/i.test(c) && !/\d{5,}/.test(c));
    if (looksLikeHeader) {
        return {
            phones: [], invalid: [], duplicates: 0, truncated: 0,
            headerError: 'No phone column found. Add a header row with a column named "phone", or paste one number per line.',
        };
    }
    return normalizePhoneList(rows.map((cells, i) => ({ value: cells[0] ?? '', row: i + 1 })));
}

/** Normalize an array of phone strings (API input). */
export function parseDncArray(values: string[]): DncParseResult {
    return normalizePhoneList(values.map((value, i) => ({ value: typeof value === 'string' ? value : '', row: i + 1 })));
}
