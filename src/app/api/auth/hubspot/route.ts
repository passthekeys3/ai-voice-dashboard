import { NextRequest, NextResponse } from 'next/server';
import { startConnect } from '@/lib/auth/connect-flow';
import { hubspot } from '@/lib/auth/connect-apps';

// OAuth scopes — split into required vs optional per HubSpot's
// advanced scope settings (mandatory since Oct 2024).
// Required: always needed for core contact sync. Must list every scope the HubSpot
// app itself requires (`oauth` is on every app), or HubSpot's page shows an error.
// Optional: deals access — not all HubSpot plans include deals.
const HUBSPOT_REQUIRED_SCOPES = [
    'oauth',
    'crm.objects.contacts.read',
    'crm.objects.contacts.write',
].join(' ');

const HUBSPOT_OPTIONAL_SCOPES = [
    'crm.objects.deals.read',
    'crm.objects.deals.write',
    'crm.schemas.contacts.read',
].join(' ');

/** GET /api/auth/hubspot - connect or disconnect HubSpot (see startConnect) */
export async function GET(request: NextRequest) {
    return startConnect(request, hubspot(), {
        authorize: (app, state) => {
            const authUrl = new URL('https://app.hubspot.com/oauth/authorize');
            authUrl.searchParams.set('client_id', app.clientId);
            authUrl.searchParams.set('redirect_uri', app.redirectUri);
            authUrl.searchParams.set('scope', HUBSPOT_REQUIRED_SCOPES);
            authUrl.searchParams.set('optional_scope', HUBSPOT_OPTIONAL_SCOPES);
            authUrl.searchParams.set('state', state);
            return NextResponse.redirect(authUrl.toString());
        },
        // trigger_config, portal_id and webhook_secret stay
        afterDisconnect: (current) => ({ ...current, access_token: null, refresh_token: null, expires_at: null, enabled: false }),
    });
}
