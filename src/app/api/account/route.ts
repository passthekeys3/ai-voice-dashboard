import { NextRequest } from 'next/server';
import { createClient as createSupabaseAdmin, type SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { getCurrentUser, isBillingAdmin } from '@/lib/auth';
import {
    unauthorized,
    forbidden,
    badRequest,
    databaseError,
    externalServiceError,
    apiSuccess,
    withErrorHandling,
} from '@/lib/api/response';
import { getStripe } from '@/lib/stripe';

// Admin client for auth user deletion (same pattern as clients/[id]/route.ts)
// Created lazily so importing this module (e.g. during `next build` page-data
// collection on a deploy without the service key) never throws.
let _supabaseAdmin: SupabaseClient | null = null;
function getSupabaseAdmin() {
    if (!_supabaseAdmin) {
        _supabaseAdmin = createSupabaseAdmin(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
        );
    }
    return _supabaseAdmin;
}

/**
 * Cancel a subscription, treating one that is already gone or canceled as done.
 * Throws if it may still be billing.
 */
async function cancelSubscription(id: string, options?: Stripe.RequestOptions) {
    const stripe = getStripe();
    try {
        // Request options (stripeAccount) go in the third argument; the second is API params
        await stripe.subscriptions.cancel(id, {}, options);
    } catch (err) {
        if ((err as { code?: string }).code === 'resource_missing') return;
        const current = await stripe.subscriptions.retrieve(id, {}, options);
        if (current.status !== 'canceled' && current.status !== 'incomplete_expired') throw err;
    }
}

/**
 * DELETE /api/account
 *
 * Permanently deletes the current user's agency and all associated data.
 * Requires the agency owner (agency_admin) and explicit confirmation body: { confirmation: "DELETE" }.
 *
 * Cleanup order:
 * 1. Cancel Stripe subscription (agency-level)
 * 2. Cancel all client Stripe subscriptions (Connect)
 *    A failure in 1 or 2 stops here, before any data is deleted.
 * 3. Delete agency record (CASCADE handles: profiles, clients, agents, calls,
 *    phone_numbers, workflows, experiments, scheduled_calls, feedback, trigger logs)
 * 4. Delete the team's auth users, current user last
 */
export const DELETE = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user) {
        return unauthorized();
    }

    // Owner only: team members must not be able to delete the agency
    if (!isBillingAdmin(user)) {
        return forbidden();
    }

    // Require explicit confirmation
    const body = await request.json();
    if (body.confirmation !== 'DELETE') {
        return badRequest('You must send { "confirmation": "DELETE" } to confirm account deletion');
    }

    const agencyId = user.agency.id;

    // Read the team now: deleting the agency removes their profile rows
    const { data: profiles, error: profilesError } = await getSupabaseAdmin()
        .from('profiles')
        .select('id')
        .eq('agency_id', agencyId);

    if (profilesError) {
        return databaseError(profilesError);
    }

    // ─── 1 & 2. Cancel Stripe subscriptions ───
    try {
        if (user.agency.subscription_id) {
            await cancelSubscription(user.agency.subscription_id);
            console.info(`[ACCOUNT DELETE] Canceled agency subscription ${user.agency.subscription_id}`);
        }

        if (user.agency.stripe_connect_account_id) {
            const { data: clientsWithSubs, error: clientsError } = await getSupabaseAdmin()
                .from('clients')
                .select('id, stripe_subscription_id')
                .eq('agency_id', agencyId)
                .not('stripe_subscription_id', 'is', null);

            if (clientsError) {
                return databaseError(clientsError);
            }

            for (const client of clientsWithSubs ?? []) {
                await cancelSubscription(client.stripe_subscription_id!, {
                    stripeAccount: user.agency.stripe_connect_account_id,
                });
            }
        }
    } catch (err) {
        console.error(`[ACCOUNT DELETE] Failed to cancel a subscription:`,
            err instanceof Error ? err.message : err);
        return externalServiceError(
            'Stripe',
            'We could not cancel a Stripe subscription, so nothing was deleted. Please try again or contact support.'
        );
    }

    // ─── 3. Delete agency record (cascades all related data) ───
    // api_trigger_log has no ON DELETE CASCADE, so its rows would block the delete
    const { error: logError } = await getSupabaseAdmin()
        .from('api_trigger_log')
        .delete()
        .eq('agency_id', agencyId);

    if (logError) {
        return databaseError(logError);
    }

    const { error } = await getSupabaseAdmin()
        .from('agencies')
        .delete()
        .eq('id', agencyId);

    if (error) {
        return databaseError(error);
    }

    console.info(`[ACCOUNT DELETE] Deleted agency ${agencyId}`);

    // ─── 4. Delete the team's auth users (current user last) ───
    // The agency is already gone, so failures here are logged and not returned
    const teamIds = (profiles ?? []).map(p => p.id).filter(id => id !== user.id);
    for (const id of [...teamIds, user.id]) {
        const { error: authError } = await getSupabaseAdmin().auth.admin.deleteUser(id);
        if (authError) {
            console.error(`[ACCOUNT DELETE] Failed to delete auth user ${id}:`, authError.message);
        }
    }

    return apiSuccess({ message: 'Account deleted' });
});
