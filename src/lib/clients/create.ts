/** Add a client to an agency. Used by the dashboard and by the AI assistant tools. */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Agency, Client } from '@/types';
import { getClientAllowance, type PlanFields } from '@/lib/billing/extra-clients';
import { ServiceError } from '@/lib/service-error';

/** The plan has no room for another client, and the agency has no paid plan to add one to. */
export class ClientLimitError extends ServiceError {
    constructor(count: number, max: number) {
        super(403, `Client limit reached (${count}/${max}).`);
    }
}

/** Another client costs extra, and nobody has agreed to that price yet. */
export class ExtraClientPriceError extends ServiceError {
    constructor(count: number, max: number, public readonly price: number) {
        super(409, `Client limit reached (${count}/${max}). Another client has an extra monthly cost, so a person needs to add it on the Clients page in BuildVoiceAI.`);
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
    /** The monthly price for an extra client that the user agreed to, in dollars */
    extra_client_price?: number | null;
}

/** The caller validates the fields and checks that the user may add clients. */
export async function createClientAccount(
    supabase: SupabaseClient,
    agency: Pick<Agency, 'id'> & PlanFields,
    { name, email, branding, billing_type, billing_amount_cents, extra_client_price }: NewClient,
): Promise<Client> {
    const allowance = getClientAllowance(agency);
    if (allowance) {
        const { included, extraPrice } = allowance;
        const { count, error } = await supabase
            .from('clients')
            .select('id', { count: 'exact', head: true })
            .eq('agency_id', agency.id);
        // Without a count we can't tell whether this client would be charged for
        if (error || count === null) throw new ClientSaveError(error ?? { message: 'No client count' });
        if (count >= included) {
            if (extraPrice === null) throw new ClientLimitError(count, included);
            if (extra_client_price !== extraPrice) throw new ExtraClientPriceError(count, included, extraPrice);
        }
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
