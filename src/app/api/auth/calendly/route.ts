import { NextRequest, NextResponse } from 'next/server';
import { startConnect } from '@/lib/auth/connect-flow';
import { calendly } from '@/lib/auth/connect-apps';
import { CALENDLY_VERIFIER_COOKIE, createPkcePair } from '@/lib/auth/pkce';

/** GET /api/auth/calendly - connect or disconnect Calendly (see startConnect) */
export async function GET(request: NextRequest) {
    return startConnect(request, calendly(), {
        authorize: (app, state) => {
            const authUrl = new URL('https://auth.calendly.com/oauth/authorize');
            authUrl.searchParams.set('client_id', app.clientId);
            authUrl.searchParams.set('redirect_uri', app.redirectUri);
            authUrl.searchParams.set('response_type', 'code');
            authUrl.searchParams.set('state', state);

            // Calendly refuses any request without PKCE. The verifier waits in a cookie for the callback.
            const { verifier, challenge } = createPkcePair();
            authUrl.searchParams.set('code_challenge_method', 'S256');
            authUrl.searchParams.set('code_challenge', challenge);

            const response = NextResponse.redirect(authUrl.toString());
            response.cookies.set(CALENDLY_VERIFIER_COOKIE, verifier, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                path: '/api/auth/calendly',
                maxAge: 5 * 60, // as long as the state is valid
            });
            return response;
        },
        afterDisconnect: (current) => ({
            ...current,
            access_token: null,
            refresh_token: null,
            expires_at: null,
            user_uri: null,
            organization_uri: null,
            enabled: false,
        }),
    });
}
