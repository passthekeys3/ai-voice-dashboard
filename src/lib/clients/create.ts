/** Add a client to an agency. Used by the dashboard and by the AI assistant tools. */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Agency, Client } from '@/types';
import { getTierConfig, getTierFromPriceId } from '@/lib/billing/tiers';
import { ServiceError } from '@/lib/service-error';

/** The agency's plan has no room for another client. */
export class ClientLimitError extends ServiceError {
    constructor(count: number, max: number) {
        super(403, `Client limit reached (${count}/${max}).`);
    }
}

export class ClientSaveError extends ServiceError {
    constructor(public readonly cause: { message: string; code?: string }) {
        super(500, 'Failed to save the client');
    }
}

export interface NewClient {
    name: string;
    email: string;
    branding?: Record<string, unknown> | null;
    billing_type?: string | null;
    billing_amount_cents?: number | null;
}

/** The caller validates the fields and checks that the user may add clients. */
export async function createClientAccount(
    supabase: SupabaseClient,
    agency: Pick<Agency, 'id' | 'subscription_price_id'>,
    { name, email, branding, billing_type, billing_amount_cents }: NewClient,
): Promise<Client> {
    const tierInfo = getTierFromPriceId(agency.subscription_price_id || '');
    const maxClients = tierInfo ? getTierConfig(tierInfo.tier, tierInfo.planType)?.limits.maxClients ?? Infinity : Infinity;
    if (maxClients !== Infinity) {
        const { count, error } = await supabase
            .from('clients')
            .select('id', { count: 'exact', head: true })
            .eq('agency_id', agency.id);
        if (!error && count !== null && count >= maxClients) throw new ClientLimitError(count, maxClients);
    }

    const baseSlug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    // Random suffix to keep slugs unique
    const slug = `${baseSlug}-${Math.random().toString(36).substring(2, 6)}`;

    const { data: client, error } = await supabase
        .from('clients')
        .insert({
            agency_id: agency.id,
            name,
            email,
            slug,
            branding: branding || {},
            ...(billing_type ? { billing_type, billing_amount_cents } : {}),
        })
        .select()
        .single();
    if (error) throw new ClientSaveError(error);
    return client as Client;
}
