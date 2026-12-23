import { NextRequest } from 'next/server';
import { ConnectProblem, exchangeCode, expiresAt, finishConnect } from '@/lib/auth/connect-flow';
import { calendly } from '@/lib/auth/connect-apps';
import { CALENDLY_VERIFIER_COOKIE } from '@/lib/auth/pkce';
import { calendlyTokenHeaders } from '@/lib/integrations/calendly';
import { DEFAULT_TOKEN_EXPIRY_SECONDS, PROVIDER_API_TIMEOUT } from '@/lib/constants/config';

/** GET /api/auth/calendly/callback - Calendly OAuth callback */
export async function GET(request: NextRequest) {
    return finishConnect(request, calendly(), async (code, app) => {
        const codeVerifier = request.cookies.get(CALENDLY_VERIFIER_COOKIE)?.value;
        if (!codeVerifier) throw new ConnectProblem('OAuth session expired');

        const tokens = await exchangeCode(app, 'https://auth.calendly.com/oauth/token', {
            grant_type: 'authorization_code',
            client_id: app.clientId,
            code,
            redirect_uri: app.redirectUri,
            code_verifier: codeVerifier,
        }, { headers: calendlyTokenHeaders(app.clientId, app.clientSecret), needs: ['access_token', 'refresh_token'] });

        return {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt(tokens.expires_in, DEFAULT_TOKEN_EXPIRY_SECONDS),
            ...await whoConnected(tokens.access_token),
        };
    });
}

/** Whose Calendly this is. The connection still works without it, so a failure is only logged. */
async function whoConnected(accessToken: string): Promise<{ user_uri: string | null; organization_uri: string | null }> {
    try {
        const response = await fetch('https://api.calendly.com/users/me', {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
        });
        if (response.ok) {
            const { resource } = await response.json();
            return { user_uri: resource?.uri || null, organization_uri: resource?.current_organization || null };
        }
    } catch (error) {
        console.error('Failed to fetch Calendly user info:', error instanceof Error ? error.message : 'Unknown error');
    }
    return { user_uri: null, organization_uri: null };
}
