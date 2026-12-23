import { NextRequest } from 'next/server';
import { exchangeCode, expiresAt, finishConnect } from '@/lib/auth/connect-flow';
import { ghl } from '@/lib/auth/connect-apps';

/** GET /api/auth/crm/callback - GHL OAuth callback */
export async function GET(request: NextRequest) {
    return finishConnect(request, ghl(), async (code, app) => {
        const tokens = await exchangeCode(app, 'https://services.leadconnectorhq.com/oauth/token', {
            grant_type: 'authorization_code',
            client_id: app.clientId,
            client_secret: app.clientSecret,
            code,
            redirect_uri: app.redirectUri,
            user_type: 'Location',
        }, { needs: ['access_token', 'refresh_token', 'locationId'] });

        return {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt(tokens.expires_in, 86400),
            oauth_location_id: tokens.locationId,
            location_id: tokens.locationId,
            auth_method: 'oauth',
        };
    });
}
