/**
 * Turn a stored GoHighLevel connection into credentials a request can use.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { createTokenRefreshCallback, type ResolvedIntegrations } from '../resolve';
import { getValidAccessToken } from './auth';
import type { GHLConfig } from './shared';

/** Credentials for the resolved connection, or null when GoHighLevel isn't connected */
export async function ghlConfigFor(
    supabase: SupabaseClient,
    owner: { agencyId: string; clientId?: string | null },
    { integrations, source }: ResolvedIntegrations,
): Promise<GHLConfig | null> {
    const ghl = integrations.ghl;
    if (!ghl?.enabled) return null;
    const locationId = ghl.location_id || '';

    if (ghl.auth_method === 'oauth' && ghl.access_token) {
        const token = await getValidAccessToken(ghl, createTokenRefreshCallback(
            supabase, owner.agencyId, owner.clientId, 'ghl', source.ghl ?? 'agency',
        ));
        return token ? { apiKey: token, locationId } : null;
    }
    return ghl.api_key ? { apiKey: ghl.api_key, locationId } : null;
}
