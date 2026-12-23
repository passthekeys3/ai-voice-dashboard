import { NextRequest, NextResponse } from 'next/server';
import { startConnect } from '@/lib/auth/connect-flow';
import { slack } from '@/lib/auth/connect-apps';

/** GET /api/auth/slack - connect or disconnect Slack (see startConnect) */
export async function GET(request: NextRequest) {
    return startConnect(request, slack(), {
        authorize: (app, state) => {
            const authUrl = new URL('https://slack.com/oauth/v2/authorize');
            authUrl.searchParams.set('client_id', app.clientId);
            authUrl.searchParams.set('redirect_uri', app.redirectUri);
            authUrl.searchParams.set('scope', 'incoming-webhook,chat:write,channels:read');
            authUrl.searchParams.set('state', state);
            return NextResponse.redirect(authUrl.toString());
        },
        afterDisconnect: (current) => ({
            ...current,
            access_token: null,
            webhook_url: null,
            channel_id: null,
            channel_name: null,
            team_name: null,
            enabled: false,
        }),
    });
}
