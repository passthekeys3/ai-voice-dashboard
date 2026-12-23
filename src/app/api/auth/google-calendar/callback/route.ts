import { NextRequest } from 'next/server';
import { exchangeCode, expiresAt, finishConnect } from '@/lib/auth/connect-flow';
import { googleCalendar } from '@/lib/auth/connect-apps';

/** GET /api/auth/google-calendar/callback - Google Calendar OAuth callback */
export async function GET(request: NextRequest) {
    return finishConnect(request, googleCalendar(), async (code, app) => {
        // Google only returns refresh_token on first auth (with prompt=consent)
        const tokens = await exchangeCode(app, 'https://oauth2.googleapis.com/token', {
            grant_type: 'authorization_code',
            client_id: app.clientId,
            client_secret: app.clientSecret,
            redirect_uri: app.redirectUri,
            code,
        }, { needs: ['access_token', 'refresh_token'] });

        return {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt(tokens.expires_in, 3600),
        };
    });
}
