/**
 * Sign-in tokens for GoHighLevel and HubSpot. Both hand out single-use refresh tokens, so
 * refreshOnce shares one refresh between everyone asking at the same time.
 */

import { PROVIDER_API_TIMEOUT } from '@/lib/constants/config';
import { decryptToken } from './token-crypto';
import { refreshOnce } from './refresh-lock';

interface StoredTokens {
    access_token?: string;
    refresh_token?: string;
    expires_at?: number;
}

type SaveTokens = (newTokens: { accessToken: string; refreshToken: string; expiresAt: number }) => Promise<void>;

/** Refresh this long before a token runs out */
const EARLY_MS = 5 * 60 * 1000;

/** Builds the CRM's getValidAccessToken: the stored token, or a new one (passed to `save`) if it has run out. */
export function tokenKeeper({ key, label, env, url, extra }: {
    key: string;
    label: string;
    /** Prefix of the client ID and secret settings */
    env: string;
    url: string;
    extra?: Record<string, string>;
}) {
    return async (stored: StoredTokens, save?: SaveTokens): Promise<string | null> => {
        const accessToken = decryptToken(stored.access_token);
        const refreshToken = decryptToken(stored.refresh_token);
        if (!accessToken) return null;
        if (stored.expires_at && Date.now() + EARLY_MS < stored.expires_at) return accessToken;
        if (!refreshToken) return null;

        const clientId = process.env[`${env}_CLIENT_ID`];
        const clientSecret = process.env[`${env}_CLIENT_SECRET`];
        if (!clientId || !clientSecret) {
            console.warn(`${label} client credentials not configured for token refresh`);
            return null;
        }

        return refreshOnce(key, refreshToken, async () => {
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams({
                        grant_type: 'refresh_token',
                        client_id: clientId,
                        client_secret: clientSecret,
                        refresh_token: refreshToken,
                        ...extra,
                    }),
                    signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
                });
                if (!response.ok) {
                    console.error(`${label} token refresh failed:`, response.status);
                    return null;
                }

                const data = await response.json();
                await save?.({
                    accessToken: data.access_token,
                    refreshToken: data.refresh_token,
                    expiresAt: Date.now() + data.expires_in * 1000,
                });
                return data.access_token;
            } catch (error) {
                console.error(`${label} token refresh error:`, error instanceof Error ? error.message : 'Unknown error');
                return null;
            }
        });
    };
}
