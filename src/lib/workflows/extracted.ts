/**
 * Helpers for fields a voice provider extracted from a call (e.g. Retell's
 * `custom_analysis_data`): sanitizing them for storage and reading them back.
 */

export type ExtractedValue = string | number | boolean;

export const EXTRACTED_KEY_PATTERN = /^[a-zA-Z0-9_]{1,64}$/;
export const EXTRACTED_VALUE_MAX_LENGTH = 1000;

/**
 * Keep only plain string/number/boolean values under safe keys.
 * Strings are trimmed and capped; non-finite numbers and everything else are dropped.
 */
export function sanitizeExtractedData(raw: unknown): Record<string, ExtractedValue> {
    const out: Record<string, ExtractedValue> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;

    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!EXTRACTED_KEY_PATTERN.test(key)) continue;
        if (key === '__proto__') continue;
        if (typeof value === 'string') {
            out[key] = value.trim().slice(0, EXTRACTED_VALUE_MAX_LENGTH);
        } else if (typeof value === 'number') {
            if (Number.isFinite(value)) out[key] = value;
        } else if (typeof value === 'boolean') {
            out[key] = value;
        }
    }
    return out;
}

/** Read the extracted fields off stored call metadata; always returns a sanitized object. */
export function getExtractedFromMetadata(metadata: unknown): Record<string, ExtractedValue> {
    if (!metadata || typeof metadata !== 'object') return {};
    return sanitizeExtractedData((metadata as Record<string, unknown>).extracted);
}

/** String form of an extracted value for templates; unknown keys give ''. */
export function extractedToString(extracted: unknown, key: string): string {
    if (!extracted || typeof extracted !== 'object') return '';
    if (!Object.prototype.hasOwnProperty.call(extracted, key)) return '';
    const value = (extracted as Record<string, unknown>)[key];
    return value == null ? '' : String(value);
}
