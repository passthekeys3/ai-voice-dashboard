import { NextRequest } from 'next/server';
import { ConnectProblem, exchangeCode, finishConnect } from '@/lib/auth/connect-flow';
import { slack } from '@/lib/auth/connect-apps';

/** GET /api/auth/slack/callback - Slack OAuth callback */
export async function GET(request: NextRequest) {
    return finishConnect(request, slack(), async (code, app) => {
        const tokens = await exchangeCode(app, 'https://slack.com/api/oauth.v2.access', {
            client_id: app.clientId,
            client_secret: app.clientSecret,
            code,
            redirect_uri: app.redirectUri,
        }, { needs: [] });

        // Slack answers 200 either way and says whether it worked in the body
        if (!tokens.ok) {
            console.error('Slack token exchange error:', tokens.error);
            throw new ConnectProblem(tokens.error || 'Token exchange failed');
        }

        return {
            access_token: tokens.access_token,
            webhook_url: tokens.incoming_webhook?.url || null,
            channel_id: tokens.incoming_webhook?.channel_id || null,
            channel_name: tokens.incoming_webhook?.channel || null,
            team_name: tokens.team?.name || null,
        };
    });
}
