/**
 * OAuth access and refresh tokens are stored encrypted inside the
 * `integrations` JSON. Encrypt on every write, decrypt on every use.
 * Values saved before encryption are plaintext and pass through unchanged.
 * Server only (uses node:crypto).
 */

import { encrypt, decrypt } from '@/lib/crypto';

const TOKEN_FIELDS = ['access_token', 'refresh_token'];
const OAUTH_PROVIDERS = ['ghl', 'hubspot', 'google_calendar', 'calendly', 'slack'];

function mapTokens<T extends object>(config: T, fn: (token: string) => string | null | undefined): T {
    const result = { ...config } as Record<string, unknown>;
    for (const field of TOKEN_FIELDS) {
        const value = result[field];
        if (typeof value === 'string' && value) result[field] = fn(value);
    }
    return result as T;
}

function mapProviders(integrations: Record<string, unknown>, fn: (token: string) => string | null | undefined) {
    const result = { ...integrations };
    for (const provider of OAUTH_PROVIDERS) {
        const config = result[provider];
        if (config && typeof config === 'object') result[provider] = mapTokens(config, fn);
    }
    return result;
}

/** A stored token in usable form, or undefined if there is none or it can't be decrypted. */
export function decryptToken(value: string | null | undefined): string | undefined {
    try {
        return decrypt(value) ?? undefined;
    } catch {
        console.error('Failed to decrypt an integration token (was ENCRYPTION_KEY changed?)');
        return undefined;
    }
}

/** One provider's config with its tokens encrypted. */
export function encryptTokens<T extends object>(config: T): T {
    return mapTokens(config, encrypt);
}

export function encryptIntegrationTokens(integrations: Record<string, unknown>): Record<string, unknown> {
    return mapProviders(integrations, encrypt);
}

export function decryptIntegrationTokens(integrations: Record<string, unknown>): Record<string, unknown> {
    return mapProviders(integrations, decryptToken);
}
