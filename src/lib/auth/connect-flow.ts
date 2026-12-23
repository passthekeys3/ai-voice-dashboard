import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { extractRedirectBase, signOAuthState, storeOAuthTokens, validateClientOwnership, verifyOAuthState } from '@/lib/auth/oauth-helpers';

/**
 * The checks every "connect an app" sign-in shares, so each app's route only holds what is its own:
 * where to send people, how to swap the code for tokens, and what to clear on disconnect.
 */

type Config = Record<string, unknown>;

export interface ConnectApp {
    /** Where its settings live in `integrations`, and the name of the result in the address */
    key: string;
    label: string;
    clientId: string | undefined;
    clientSecret: string | undefined;
    redirectUri: string;
    /** The page to return to for the agency's own connection */
    home: '/settings' | '/integrations';
    /** Whether a client can have a connection of its own */
    perClient: boolean;
}

/** A problem to show the person on the page they come back to */
export class ConnectProblem extends Error {}

const STATE_LIFETIME_MS = 5 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 15_000;

const pageFor = (app: ConnectApp, clientId?: string | null) => (clientId ? `/clients/${clientId}` : app.home);

function backTo(request: NextRequest, app: ConnectApp, page: string, result: 'connected' | 'disconnected' | { problem: string }) {
    const url = new URL(page, request.url);
    url.searchParams.set(app.key, typeof result === 'string' ? result : 'error');
    if (typeof result !== 'string') url.searchParams.set('message', result.problem);
    return NextResponse.redirect(url);
}

/**
 * GET /api/auth/<app>: send the person to the app to approve us, or disconnect it.
 *
 *   ?clientId=xxx        → for one client instead of the agency
 *   ?action=disconnect   → disconnect (on any plan, so nobody is stuck with a connection)
 */
export async function startConnect(request: NextRequest, app: ConnectApp, steps: {
    authorize: (app: ConnectApp & { clientId: string }, state: string) => NextResponse;
    /** What is left of the agency's settings for this app once it is disconnected */
    afterDisconnect: (current: Config) => Config;
    beforeDisconnect?: (supabase: SupabaseClient, current: Config | undefined, owner: { agencyId?: string; clientId?: string }) => Promise<void>;
}): Promise<NextResponse> {
    try {
        const user = await getCurrentUser();
        if (!user || !isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const agencyId = user.agency.id;
        const { searchParams } = new URL(request.url);
        const clientId = app.perClient ? searchParams.get('clientId') : null;
        if (clientId && !await validateClientOwnership(createServiceClient(), clientId, agencyId)) {
            return NextResponse.json({ error: 'Client not found' }, { status: 404 });
        }

        if (searchParams.get('action') === 'disconnect') {
            const failed = await disconnect(app, agencyId, clientId, steps);
            if (failed) console.error(`Failed to disconnect ${app.label}${clientId ? ' for client' : ''}:`, failed);
            return backTo(request, app, pageFor(app, clientId), failed ? { problem: 'Failed to disconnect' } : 'disconnected');
        }

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'crm_integrations', user.agency.beta_ends_at);
        if (tierError) {
            return NextResponse.json({ error: tierError }, { status: 403 });
        }

        if (!app.clientId || !app.clientSecret) {
            return NextResponse.json({ error: `${app.label} OAuth not configured. Please set its client ID and client secret.` }, { status: 500 });
        }

        return steps.authorize({ ...app, clientId: app.clientId }, signOAuthState({ agencyId, clientId }, app.clientSecret));
    } catch (error) {
        console.error(`${app.label} OAuth initiation error:`, error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/** Returns an error code when the change could not be saved. */
async function disconnect(
    app: ConnectApp,
    agencyId: string,
    clientId: string | null,
    { afterDisconnect, beforeDisconnect }: Parameters<typeof startConnect>[2],
): Promise<string | null> {
    const supabase = createServiceClient();
    const updated_at = new Date().toISOString();

    if (clientId) {
        const { data: client } = await supabase
            .from('clients')
            .select('integrations')
            .eq('id', clientId)
            .eq('agency_id', agencyId)
            .single();
        const { [app.key]: removed, ...rest } = (client?.integrations as Record<string, Config>) || {};
        await beforeDisconnect?.(supabase, removed, { clientId });
        const { error } = await supabase
            .from('clients')
            .update({ integrations: Object.keys(rest).length > 0 ? rest : null, updated_at })
            .eq('id', clientId)
            .eq('agency_id', agencyId);
        return error?.code ?? null;
    }

    const { data: agency } = await supabase
        .from('agencies')
        .select('integrations')
        .eq('id', agencyId)
        .single();
    const current = (agency?.integrations as Record<string, Config> | null)?.[app.key];
    await beforeDisconnect?.(supabase, current, { agencyId });
    const { error } = await supabase
        .from('agencies')
        .update({ integrations: { ...agency?.integrations, [app.key]: afterDisconnect(current ?? {}) }, updated_at })
        .eq('id', agencyId);
    return error?.code ?? null;
}

/** GET /api/auth/<app>/callback: the person approved us, so swap the code for tokens and save them. */
export async function finishConnect(
    request: NextRequest,
    app: ConnectApp,
    /** Returns what to save. Throw a ConnectProblem to show the person a message. */
    getTokens: (code: string, app: ConnectApp & { clientId: string; clientSecret: string }) => Promise<Config>,
): Promise<NextResponse> {
    let page: string = app.home;
    const stop = (problem: string) => backTo(request, app, page, { problem });
    try {
        const { searchParams } = new URL(request.url);
        const code = searchParams.get('code');
        const state = searchParams.get('state');
        const denied = searchParams.get('error');

        if (denied) {
            console.error(`${app.label} OAuth error:`, denied);
            page = extractRedirectBase(state, app.home);
            return stop(denied);
        }
        if (!code || !state) return stop('Missing code or state');
        if (!app.clientSecret) return stop('Server configuration error');

        const stateData = verifyOAuthState(state, app.clientSecret);
        if (!stateData) return stop('Invalid state parameter');
        const { agencyId, clientId, timestamp } = stateData;
        page = pageFor(app, clientId);
        if (Date.now() - timestamp > STATE_LIFETIME_MS) return stop('OAuth session expired');

        // The signature stops tampering; this makes sure the person finishing is from the agency that started
        const user = await getCurrentUser();
        if (!user || !isAgencyAdmin(user)) return stop('Session expired or unauthorized');
        if (user.agency.id !== agencyId) {
            console.error(`${app.label} OAuth: session agency ${user.agency.id} does not match state agency ${agencyId}`);
            return stop('Agency mismatch');
        }

        // Read the plan again in case it changed along the way
        const supabase = createServiceClient();
        const { data: agency } = await supabase
            .from('agencies')
            .select('subscription_price_id, subscription_status, beta_ends_at')
            .eq('id', agencyId)
            .single();
        if (!agency) return stop('Agency not found');
        if (checkFeatureAccess(agency.subscription_price_id, agency.subscription_status, 'crm_integrations', agency.beta_ends_at)) {
            return stop('Integrations require a Growth plan or higher');
        }
        if (!app.clientId) {
            console.error(`${app.label} OAuth callback: missing client ID`);
            return stop('Server configuration error');
        }

        const tokens = await getTokens(code, { ...app, clientId: app.clientId, clientSecret: app.clientSecret });
        const storeError = await storeOAuthTokens(supabase, app.key, agencyId, clientId, { ...tokens, enabled: true });
        if (storeError) {
            console.error(`Failed to store ${app.label} tokens:`, storeError);
            return stop('Failed to save tokens');
        }
        return backTo(request, app, page, 'connected');
    } catch (error) {
        if (error instanceof ConnectProblem) return stop(error.message);
        console.error(`${app.label} OAuth callback error:`, error instanceof Error ? error.message : 'Unknown error');
        page = app.home;
        return stop('Internal error');
    }
}

/** Swap a code for tokens. `needs` lists what the reply must contain. */
export async function exchangeCode(
    app: ConnectApp,
    url: string,
    body: Record<string, string>,
    { headers = { 'Content-Type': 'application/x-www-form-urlencoded' }, needs }: { headers?: HeadersInit; needs: string[] },
// The shape is each app's own
// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
    const response = await fetch(url, {
        method: 'POST',
        headers,
        body: new URLSearchParams(body),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
    if (!response.ok) {
        console.error(`${app.label} token exchange error:`, response.status);
        throw new ConnectProblem('Failed to exchange code');
    }
    const tokens = await response.json();
    const missing = needs.filter((field) => !tokens[field]);
    if (missing.length > 0) {
        console.error(`${app.label} token exchange is missing:`, missing.join(', '));
        throw new ConnectProblem('Incomplete token response');
    }
    return tokens;
}

/** When a token runs out, given how many seconds the app says it lasts. */
export const expiresAt = (seconds: unknown, fallback: number) =>
    Date.now() + (typeof seconds === 'number' ? seconds : fallback) * 1000;
