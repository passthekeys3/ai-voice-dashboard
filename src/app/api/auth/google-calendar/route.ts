import { NextRequest, NextResponse } from 'next/server';
import { startConnect } from '@/lib/auth/connect-flow';
import { googleCalendar } from '@/lib/auth/connect-apps';

// Only what lib/integrations/gcal.ts uses
const GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.readonly',
].join(' ');

/** GET /api/auth/google-calendar - connect or disconnect the agency's Google Calendar (see startConnect) */
export async function GET(request: NextRequest) {
    return startConnect(request, googleCalendar(), {
        authorize: (app, state) => {
            const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
            authUrl.searchParams.set('client_id', app.clientId);
            authUrl.searchParams.set('redirect_uri', app.redirectUri);
            authUrl.searchParams.set('scope', GOOGLE_SCOPES);
            authUrl.searchParams.set('state', state);
            authUrl.searchParams.set('response_type', 'code');
            authUrl.searchParams.set('access_type', 'offline');
            // prompt=consent ensures a refresh token is always returned
            // (Google only sends refresh_token on first authorization otherwise)
            authUrl.searchParams.set('prompt', 'consent');
            return NextResponse.redirect(authUrl.toString());
        },
        afterDisconnect: () => ({ enabled: false }),
    });
}
