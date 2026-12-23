import { NextRequest, NextResponse } from 'next/server';
import { startConnect } from '@/lib/auth/connect-flow';
import { ghl } from '@/lib/auth/connect-apps';
import { getGhlScopes } from '@/lib/integrations/ghl/scopes';
import { uninstallConnectionFromGhl, type StoredGhlConfig } from '@/lib/integrations/ghl/uninstall';

/** GET /api/auth/crm - connect or disconnect GoHighLevel (see startConnect) */
export async function GET(request: NextRequest) {
    return startConnect(request, ghl(), {
        authorize: (app, state) => {
            // Location-level access, least-privilege scopes: see scopes.ts
            const authUrl = new URL('https://marketplace.gohighlevel.com/oauth/chooselocation');
            authUrl.searchParams.set('response_type', 'code');
            authUrl.searchParams.set('redirect_uri', app.redirectUri);
            authUrl.searchParams.set('client_id', app.clientId);
            authUrl.searchParams.set('scope', getGhlScopes());
            authUrl.searchParams.set('state', state);
            return NextResponse.redirect(authUrl.toString());
        },
        // Tell HighLevel the app is uninstalled (marketplace requirement); best effort
        beforeDisconnect: async (supabase, current, owner) => {
            await uninstallConnectionFromGhl(supabase, current as StoredGhlConfig | undefined, owner);
        },
        // An API key, trigger settings and calling window are the agency's own, so they stay
        afterDisconnect: (current) => ({
            ...current,
            access_token: null,
            refresh_token: null,
            expires_at: null,
            oauth_location_id: null,
            auth_method: current.api_key ? 'api_key' : null,
            enabled: !!current.api_key,
        }),
    });
}
