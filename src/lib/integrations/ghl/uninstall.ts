/**
 * HighLevel uninstall handling.
 *
 * HighLevel's marketplace requires that disconnecting in our app also
 * uninstalls the app on their side ("Uninstall Application" API), and that we
 * react to their UNINSTALL webhook when a user removes the app from inside
 * HighLevel. Both paths end in the same place: stored OAuth tokens are cleared.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { GHL_API_BASE } from './shared';
import { getValidAccessToken } from './auth';
import { PROVIDER_API_TIMEOUT } from '@/lib/constants/config';

export interface StoredGhlConfig {
    access_token?: string | null;
    refresh_token?: string | null;
    expires_at?: number | null;
    oauth_location_id?: string | null;
    location_id?: string | null;
    auth_method?: string | null;
    api_key?: string | null;
    enabled?: boolean;
    [key: string]: unknown;
}

export type UninstallOutcome = 'uninstalled' | 'skipped' | 'failed';

/**
 * HighLevel app id. Client ids look like `<appId>-<suffix>`, so it can be
 * derived; `GHL_APP_ID` overrides if that ever stops being true.
 */
export function getGhlAppId(env: Record<string, string | undefined> = process.env): string | null {
    const explicit = env.GHL_APP_ID?.trim();
    if (explicit) return explicit;
    const prefix = env.GHL_CLIENT_ID?.trim().split('-')[0];
    return prefix || null;
}

/** Call HighLevel's "Uninstall Application" API for one location. */
export async function uninstallGhlApp(args: {
    accessToken: string;
    locationId: string;
    appId: string;
    fetchImpl?: typeof fetch;
}): Promise<boolean> {
    const { accessToken, locationId, appId, fetchImpl = fetch } = args;
    try {
        const response = await fetchImpl(
            `${GHL_API_BASE}/marketplace/app/${encodeURIComponent(appId)}/installations`,
            {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    'Version': '2021-07-28',
                },
                body: JSON.stringify({ locationId }),
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            },
        );
        if (!response.ok) {
            console.error('GHL uninstall failed:', response.status);
            return false;
        }
        return true;
    } catch (error) {
        console.error('GHL uninstall error:', error instanceof Error ? error.message : 'Unknown error');
        return false;
    }
}

/** The stored GHL config with its OAuth connection removed (API-key setup is kept). */
export function clearGhlOAuth(ghl: StoredGhlConfig | null | undefined): StoredGhlConfig {
    const hasApiKey = !!ghl?.api_key;
    return {
        ...(ghl ?? {}),
        access_token: null,
        refresh_token: null,
        expires_at: null,
        oauth_location_id: null,
        auth_method: hasApiKey ? 'api_key' : null,
        enabled: hasApiKey,
    };
}

type Row = { id: string; integrations: Record<string, unknown> | null };

function ghlOf(row: Row): StoredGhlConfig | undefined {
    return (row.integrations?.ghl as StoredGhlConfig | undefined) ?? undefined;
}

/** Rows (clients, agencies) whose stored GHL connection is for this location. */
async function findConnections(supabase: SupabaseClient, locationId: string) {
    const [clients, agencies] = await Promise.all([
        supabase.from('clients').select('id, integrations')
            .filter('integrations->ghl->>location_id', 'eq', locationId),
        supabase.from('agencies').select('id, integrations')
            .filter('integrations->ghl->>location_id', 'eq', locationId),
    ]);
    return {
        clients: ((clients.data ?? []) as Row[]),
        agencies: ((agencies.data ?? []) as Row[]),
    };
}

/**
 * Disconnect side: uninstall the app from HighLevel for a connection that is
 * about to be removed. Best effort, never throws; the caller removes the
 * stored connection whatever this returns.
 *
 * Skipped when the connection is not OAuth, or when another client/agency in
 * our database still uses the same location (uninstalling would break it).
 */
export async function uninstallConnectionFromGhl(
    supabase: SupabaseClient,
    ghl: StoredGhlConfig | null | undefined,
    exclude: { clientId?: string; agencyId?: string },
): Promise<UninstallOutcome> {
    try {
        if (!ghl || ghl.auth_method !== 'oauth' || !ghl.access_token) return 'skipped';

        const locationId = ghl.oauth_location_id || ghl.location_id;
        const appId = getGhlAppId();
        if (!locationId || !appId) return 'skipped';

        const { clients, agencies } = await findConnections(supabase, locationId);
        const shared =
            clients.some(c => c.id !== exclude.clientId && ghlOf(c)?.access_token) ||
            agencies.some(a => a.id !== exclude.agencyId && ghlOf(a)?.access_token);
        if (shared) return 'skipped';

        // Refreshes the token if it expired. Nothing is persisted: the
        // connection is being deleted right after this.
        const accessToken = await getValidAccessToken({
            access_token: ghl.access_token,
            refresh_token: ghl.refresh_token ?? undefined,
            expires_at: ghl.expires_at ?? undefined,
        });
        if (!accessToken) return 'failed';

        return (await uninstallGhlApp({ accessToken, locationId, appId })) ? 'uninstalled' : 'failed';
    } catch (error) {
        console.error('GHL uninstall error:', error instanceof Error ? error.message : 'Unknown error');
        return 'failed';
    }
}

/**
 * Webhook side: HighLevel told us the app was uninstalled from a location.
 * Clears the OAuth tokens of every connection for that location.
 */
export async function clearConnectionsForLocation(
    supabase: SupabaseClient,
    locationId: string,
): Promise<{ agencyIds: string[]; clientIds: string[] }> {
    const { clients, agencies } = await findConnections(supabase, locationId);
    const now = new Date().toISOString();
    const result = { agencyIds: [] as string[], clientIds: [] as string[] };

    for (const client of clients) {
        const { error } = await supabase.from('clients').update({
            integrations: { ...client.integrations, ghl: clearGhlOAuth(ghlOf(client)) },
            updated_at: now,
        }).eq('id', client.id);
        if (!error) result.clientIds.push(client.id);
    }
    for (const agency of agencies) {
        const { error } = await supabase.from('agencies').update({
            integrations: { ...agency.integrations, ghl: clearGhlOAuth(ghlOf(agency)) },
            updated_at: now,
        }).eq('id', agency.id);
        if (!error) result.agencyIds.push(agency.id);
    }
    return result;
}
