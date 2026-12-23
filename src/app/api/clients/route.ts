import { NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import {
    unauthorized,
    forbidden,
    databaseError,
    apiSuccess,
    created,
    validateRequest,
    badRequest,
    conflict,
    withErrorHandling,
} from '@/lib/api/response';
import { VALID_BILLING_TYPES } from '@/lib/constants/config';
import { isSubscriptionActive } from '@/lib/billing/tiers';
import { ClientLimitError, ClientSaveError, ExtraClientPriceError, createClientAccount } from '@/lib/clients/create';
import { maskClientApiKeys } from '@/lib/clients/mask-keys';

export const GET = withErrorHandling(async () => {
    const user = await getCurrentUser();
    if (!user) {
        return unauthorized();
    }

    if (!isAgencyAdmin(user)) {
        return forbidden();
    }

    const supabase = await createClient();

    const { data: clients, error } = await supabase
        .from('clients')
        .select('*')
        .eq('agency_id', user.agency.id)
        .order('created_at', { ascending: false })
        .limit(200);

    if (error) {
        return databaseError(error);
    }

    // Mask API keys — never return raw keys to the frontend
    const safeClients = (clients || []).map(maskClientApiKeys);

    return apiSuccess(safeClients);
});

export const POST = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user) {
        return unauthorized();
    }

    if (!isAgencyAdmin(user)) {
        return forbidden();
    }

    // Block expired/inactive subscriptions from creating clients
    const subError = isSubscriptionActive(
        user.agency.subscription_status,
        user.agency.subscription_price_id,
        user.agency.beta_ends_at,
    );
    if (subError) {
        return forbidden(subError);
    }

    const body = await request.json();
    const { name, email, branding, billing_type, billing_amount_cents, extra_client_price } = body;

    // Validate required fields
    const validationError = validateRequest([
        { field: 'name', value: name, required: true, type: 'string', minLength: 1, maxLength: 100 },
        { field: 'email', value: email, required: true, type: 'email' },
    ]);

    if (validationError) {
        return validationError;
    }

    // Validate billing fields if provided
    if (billing_type !== null && billing_type !== undefined) {
        if (!VALID_BILLING_TYPES.includes(billing_type)) {
            return badRequest(`Invalid billing type. Must be one of: ${VALID_BILLING_TYPES.join(', ')}`);
        }
    }

    if (billing_amount_cents !== null && billing_amount_cents !== undefined) {
        if (typeof billing_amount_cents !== 'number' || billing_amount_cents < 0) {
            return badRequest('Billing amount must be a non-negative number');
        }
    }

    // If billing_type is set, require billing_amount_cents
    if (billing_type && (billing_amount_cents === null || billing_amount_cents === undefined)) {
        return badRequest('Billing amount is required when billing type is set');
    }

    try {
        return created(await createClientAccount(await createClient(), user.agency, {
            name, email, branding, billing_type, billing_amount_cents, extra_client_price,
        }));
    } catch (error) {
        if (error instanceof ClientLimitError) {
            return forbidden(`${error.message} Upgrade your plan to add more clients.`);
        }
        if (error instanceof ExtraClientPriceError) {
            return conflict(`This client is over your plan's limit and adds $${error.price} a month. Check the price and try again.`);
        }
        if (error instanceof ClientSaveError) return databaseError(error.cause);
        throw error;
    }
});
