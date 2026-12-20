/**
 * HighLevel (GHL) webhook signature verification.
 *
 * HighLevel signs every webhook with Ed25519 and sends two headers:
 *   - X-GHL-Signature      base64 signature of the raw request body
 *   - X-GHL-Signature-Kid  id of the key that signed it
 *
 * Their guide says the signing key rotates on 2026-12-21 at 07:30 UTC and that
 * receivers should accept either key during the transition, and that
 * "integrations that look up the public key by key ID need no change". So we do
 * both: look the key up by kid (keys are immutable, so cache by kid) and also
 * keep the two published keys as a fallback, so a failed lookup can never
 * reject genuine webhooks.
 */

import crypto from 'crypto';
import { GHL_API_BASE } from './shared';

function pemFromSpkiBase64(base64: string): string {
    return `-----BEGIN PUBLIC KEY-----\n${base64}\n-----END PUBLIC KEY-----`;
}

/** Keys published in HighLevel's Webhook Integration Guide (current + new). */
export const GHL_STATIC_PUBLIC_KEYS: readonly string[] = [
    // current key (valid until 2026-12-21 07:30 UTC)
    pemFromSpkiBase64('MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg='),
    // new key (signs every webhook from 2026-12-21 07:30 UTC)
    pemFromSpkiBase64('MCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY='),
];

/** Key ids are 16 url-safe characters; anything else is never fetched. */
const KID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const KEY_LOOKUP_TIMEOUT_MS = 5_000;

/** Keys never change once issued, so a module-level cache is safe. */
const keyCache = new Map<string, string>();

export function clearGhlKeyCache(): void {
    keyCache.clear();
}

/** Fetch a public key (PEM) by kid from HighLevel. Returns null on any failure. */
export async function fetchGhlVerificationKey(
    kid: string,
    fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
    if (!KID_PATTERN.test(kid)) return null;

    const cached = keyCache.get(kid);
    if (cached) return cached;

    try {
        const response = await fetchImpl(
            `${GHL_API_BASE}/marketplace/webhook/verification-key/${kid}`,
            { signal: AbortSignal.timeout(KEY_LOOKUP_TIMEOUT_MS) },
        );
        if (!response.ok) return null;

        const data = await response.json() as { kid?: string; algorithm?: string; publicKey?: string };
        if (!data.publicKey || typeof data.publicKey !== 'string') return null;
        if (data.algorithm && data.algorithm.toLowerCase() !== 'ed25519') return null;

        keyCache.set(kid, data.publicKey);
        return data.publicKey;
    } catch {
        return null;
    }
}

function verifyWithKey(rawBody: string, signatureBase64: string, publicKeyPem: string): boolean {
    try {
        return crypto.verify(
            null,
            Buffer.from(rawBody, 'utf8'),
            publicKeyPem,
            Buffer.from(signatureBase64, 'base64'),
        );
    } catch {
        return false;
    }
}

/**
 * Verify a HighLevel webhook. `kid` may be null (older deliveries); the static
 * keys still apply then. Never throws.
 */
export async function verifyGhlWebhookSignature(
    rawBody: string,
    signature: string,
    kid: string | null,
    options: { fetchImpl?: typeof fetch; staticKeys?: readonly string[] } = {},
): Promise<boolean> {
    if (!signature) return false;

    if (kid) {
        const fetched = await fetchGhlVerificationKey(kid, options.fetchImpl);
        if (fetched && verifyWithKey(rawBody, signature, fetched)) return true;
    }

    const staticKeys = options.staticKeys ?? GHL_STATIC_PUBLIC_KEYS;
    return staticKeys.some(key => verifyWithKey(rawBody, signature, key));
}
