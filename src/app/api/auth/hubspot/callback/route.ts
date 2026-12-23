import { NextRequest } from 'next/server';
import { exchangeCode, expiresAt, finishConnect } from '@/lib/auth/connect-flow';
import { hubspot } from '@/lib/auth/connect-apps';

/** GET /api/auth/hubspot/callback - HubSpot OAuth callback */
export async function GET(request: NextRequest) {
    return finishConnect(request, hubspot(), async (code, app) => {
        const tokens = await exchangeCode(app, 'https://api.hubapi.com/oauth/v3/token', {
            grant_type: 'authorization_code',
            client_id: app.clientId,
            client_secret: app.clientSecret,
            redirect_uri: app.redirectUri,
            code,
        }, { needs: ['access_token', 'refresh_token'] });

        return {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt(tokens.expires_in, 21600), // HubSpot tokens typically last 6h
        };
    });
}
