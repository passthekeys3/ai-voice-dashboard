import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createServiceClient } from '@/lib/supabase/server';
import { getTierFromPriceId, getTierConfig, TRIAL_PRICE_ID } from '@/lib/billing/tiers';
import { getStripe } from '@/lib/stripe';

/**
 * Monthly Invoice Generation Cron
 *
 * POST /api/cron/generate-invoices
 *
 * Runs on the 1st of each month at 6 AM UTC.
 *
 * 1. Client per-minute usage invoices (via agency Connect accounts)
 * 2. Client subscription invoices (via agency Connect accounts)
 * 3. Agency client overage charges (billed to agency's platform subscription)
 *
 * Protected by CRON_SECRET bearer token.
 */

export async function POST(request: NextRequest) {
    try {
        // Verify cron secret
        const authHeader = request.headers.get('authorization');
        const cronSecret = process.env.CRON_SECRET;

        if (!cronSecret) {
            console.error('CRON_SECRET not configured - rejecting cron request for security');
            return NextResponse.json({ error: 'Service not configured' }, { status: 503 });
        }

        const expected = `Bearer ${cronSecret}`;
        if (!authHeader || authHeader.length !== expected.length ||
            !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected))) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const supabase = createServiceClient();

        // Calculate previous month's period
        const now = new Date();
        const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
        const periodStart = prevMonth.toISOString().split('T')[0];
        const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0))
            .toISOString().split('T')[0];
        const monthLabel = prevMonth.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

        // Get all per_minute clients with Stripe customer IDs, joined with agency Connect info
        const { data: clients, error: clientsError } = await supabase
            .from('clients')
            .select(`
                id, name, stripe_customer_id, billing_amount_cents, agency_id,
                agencies!inner (
                    id,
                    stripe_connect_account_id,
                    stripe_connect_charges_enabled,
                    platform_fee_percent
                )
            `)
            .eq('billing_type', 'per_minute')
            .eq('is_active', true)
            .not('stripe_customer_id', 'is', null);

        if (clientsError) {
            console.error('Failed to fetch clients for invoicing:', clientsError.code);
            return NextResponse.json({ error: 'Failed to fetch clients' }, { status: 500 });
        }

        const stripe = getStripe();
        const results: { clientId?: string; agencyId?: string; clientName?: string; agencyName?: string; billingType: string; status: string; amount?: number }[] = [];

        // ---- Per-Minute Clients ----
        if (clients && clients.length > 0) {
            for (const client of clients) {
                try {
                    const agency = client.agencies as unknown as {
                        id: string;
                        stripe_connect_account_id: string | null;
                        stripe_connect_charges_enabled: boolean;
                        platform_fee_percent: number | null;
                    };

                    if (!agency?.stripe_connect_account_id || !agency.stripe_connect_charges_enabled) {
                        results.push({ clientId: client.id, clientName: client.name, billingType: 'per_minute', status: 'skipped_no_connect' });
                        continue;
                    }

                    const stripeAccountOptions = { stripeAccount: agency.stripe_connect_account_id };

                    const { data: usage } = await supabase
                        .from('usage')
                        .select('total_calls, total_minutes, total_cost_cents')
                        .eq('client_id', client.id)
                        .eq('period_start', periodStart)
                        .eq('period_end', periodEnd)
                        .single();

                    if (!usage || usage.total_cost_cents <= 0) {
                        results.push({ clientId: client.id, clientName: client.name, billingType: 'per_minute', status: 'skipped_no_usage' });
                        continue;
                    }

                    await stripe.invoiceItems.create(
                        {
                            customer: client.stripe_customer_id!,
                            amount: usage.total_cost_cents,
                            currency: 'usd',
                            description: `Voice AI Usage: ${Number(usage.total_minutes).toFixed(1)} minutes (${usage.total_calls} calls) - ${monthLabel}`,
                        },
                        { ...stripeAccountOptions, idempotencyKey: `ii-pm-${client.id}-${periodStart}` }
                    );

                    const feePercent = agency.platform_fee_percent || 0;
                    const applicationFeeAmount = feePercent > 0
                        ? Math.round(usage.total_cost_cents * (feePercent / 100))
                        : undefined;

                    const invoice = await stripe.invoices.create(
                        {
                            customer: client.stripe_customer_id!,
                            // Without this the invoice item above is left off and the total is $0
                            pending_invoice_items_behavior: 'include',
                            auto_advance: true,
                            collection_method: 'charge_automatically',
                            ...(applicationFeeAmount && { application_fee_amount: applicationFeeAmount }),
                        },
                        { ...stripeAccountOptions, idempotencyKey: `inv-pm-${client.id}-${periodStart}` }
                    );

                    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
                    await supabase
                        .from('clients')
                        .update({ next_billing_date: nextMonth.toISOString() })
                        .eq('id', client.id);

                    results.push({ clientId: client.id, clientName: client.name, billingType: 'per_minute', status: 'invoiced', amount: usage.total_cost_cents });

                    const feeNote = applicationFeeAmount ? ` (platform fee: $${(applicationFeeAmount / 100).toFixed(2)})` : '';
                    console.info(`[per_minute] Invoice created for ${client.name}: $${(usage.total_cost_cents / 100).toFixed(2)}${feeNote} (${invoice.id})`);
                } catch (err) {
                    console.error(`Failed to create per_minute invoice for client ${client.id}:`, err instanceof Error ? err.message : 'Unknown error');
                    results.push({ clientId: client.id, clientName: client.name, billingType: 'per_minute', status: 'error' });
                }
            }
        }

        // ---- Subscription (Fixed Monthly) Clients ----
        const { data: subClients, error: subClientsError } = await supabase
            .from('clients')
            .select(`
                id, name, stripe_customer_id, billing_amount_cents, agency_id,
                agencies!inner (
                    id,
                    stripe_connect_account_id,
                    stripe_connect_charges_enabled,
                    platform_fee_percent
                )
            `)
            .eq('billing_type', 'subscription')
            .eq('is_active', true)
            .not('stripe_customer_id', 'is', null);

        if (subClientsError) {
            console.error('Failed to fetch subscription clients for invoicing:', subClientsError.code);
        }

        if (subClients && subClients.length > 0) {
            for (const client of subClients) {
                try {
                    const agency = client.agencies as unknown as {
                        id: string;
                        stripe_connect_account_id: string | null;
                        stripe_connect_charges_enabled: boolean;
                        platform_fee_percent: number | null;
                    };

                    if (!agency?.stripe_connect_account_id || !agency.stripe_connect_charges_enabled) {
                        results.push({ clientId: client.id, clientName: client.name, billingType: 'subscription', status: 'skipped_no_connect' });
                        continue;
                    }

                    const amountCents = client.billing_amount_cents;
                    if (!amountCents || amountCents <= 0) {
                        results.push({ clientId: client.id, clientName: client.name, billingType: 'subscription', status: 'skipped_no_amount' });
                        continue;
                    }

                    const stripeAccountOptions = { stripeAccount: agency.stripe_connect_account_id };

                    await stripe.invoiceItems.create(
                        {
                            customer: client.stripe_customer_id!,
                            amount: amountCents,
                            currency: 'usd',
                            description: `Monthly AI Voice Agent Service - ${monthLabel}`,
                        },
                        { ...stripeAccountOptions, idempotencyKey: `ii-sub-${client.id}-${periodStart}` }
                    );

                    const feePercent = agency.platform_fee_percent || 0;
                    const applicationFeeAmount = feePercent > 0
                        ? Math.round(amountCents * (feePercent / 100))
                        : undefined;

                    const invoice = await stripe.invoices.create(
                        {
                            customer: client.stripe_customer_id!,
                            // Without this the invoice item above is left off and the total is $0
                            pending_invoice_items_behavior: 'include',
                            auto_advance: true,
                            collection_method: 'charge_automatically',
                            ...(applicationFeeAmount && { application_fee_amount: applicationFeeAmount }),
                        },
                        { ...stripeAccountOptions, idempotencyKey: `inv-sub-${client.id}-${periodStart}` }
                    );

                    const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
                    await supabase
                        .from('clients')
                        .update({ next_billing_date: nextMonth.toISOString() })
                        .eq('id', client.id);

                    results.push({ clientId: client.id, clientName: client.name, billingType: 'subscription', status: 'invoiced', amount: amountCents });

                    const feeNote = applicationFeeAmount ? ` (platform fee: $${(applicationFeeAmount / 100).toFixed(2)})` : '';
                    console.info(`[subscription] Invoice created for ${client.name}: $${(amountCents / 100).toFixed(2)}${feeNote} (${invoice.id})`);
                } catch (err) {
                    console.error(`Failed to create subscription invoice for client ${client.id}:`, err instanceof Error ? err.message : 'Unknown error');
                    results.push({ clientId: client.id, clientName: client.name, billingType: 'subscription', status: 'error' });
                }
            }
        }

        // ---- Agency Client Overage Billing ----
        // For each agency with an active subscription, count active clients
        // and charge for any over the tier limit.
        const { data: agencies, error: agenciesError } = await supabase
            .from('agencies')
            .select('id, name, stripe_customer_id, subscription_status, subscription_price_id')
            .in('subscription_status', ['active', 'trialing']);

        if (agenciesError) {
            console.error('Failed to fetch agencies for overage billing:', agenciesError.code);
        }

        if (agencies && agencies.length > 0) {
            for (const agency of agencies) {
                try {
                    if (!agency.stripe_customer_id || !agency.subscription_price_id) {
                        continue;
                    }
                    // Free trials are never charged, even after an abandoned checkout
                    if (agency.subscription_price_id === TRIAL_PRICE_ID) continue;

                    // Determine tier and plan type from price ID
                    const tierInfo = getTierFromPriceId(agency.subscription_price_id);
                    if (!tierInfo) continue;

                    const tierConfig = getTierConfig(tierInfo.tier, tierInfo.planType);
                    if (!tierConfig) continue;

                    const maxClients = tierConfig.limits.maxClients;
                    const overageRate = tierConfig.limits.additionalClientPrice;

                    // Count active clients for this agency
                    const { count: clientCount, error: countError } = await supabase
                        .from('clients')
                        .select('id', { count: 'exact', head: true })
                        .eq('agency_id', agency.id)
                        .eq('is_active', true);

                    if (countError || clientCount === null) {
                        console.error(`Failed to count clients for agency ${agency.id}:`, countError?.code ?? 'unknown');
                        continue;
                    }

                    const extraClients = clientCount - maxClients;
                    if (extraClients <= 0) continue;

                    const overageCents = extraClients * overageRate * 100; // overageRate is in dollars

                    // Create an invoice item on the agency's platform subscription customer.
                    // This attaches to their next automatic Stripe subscription invoice
                    // (intentional — overage is billed with the subscription cycle, not standalone).
                    await stripe.invoiceItems.create({
                        customer: agency.stripe_customer_id,
                        amount: overageCents,
                        currency: 'usd',
                        description: `Additional clients overage: ${extraClients} extra client${extraClients > 1 ? 's' : ''} × $${overageRate}/client - ${monthLabel}`,
                    }, { idempotencyKey: `ii-overage-${agency.id}-${periodStart}` });

                    results.push({
                        agencyId: agency.id,
                        agencyName: agency.name,
                        billingType: 'client_overage',
                        status: 'invoiced',
                        amount: overageCents,
                    });

                    console.info(`[client_overage] Invoice item created for ${agency.name}: ${extraClients} extra clients × $${overageRate} = $${(overageCents / 100).toFixed(2)}`);
                } catch (err) {
                    console.error(`Failed to create client overage invoice for agency ${agency.id}:`, err instanceof Error ? err.message : 'Unknown error');
                    results.push({
                        agencyId: agency.id,
                        agencyName: agency.name,
                        billingType: 'client_overage',
                        status: 'error',
                    });
                }
            }
        }

        const invoicesCreated = results.filter(r => r.status === 'invoiced').length;
        const errors = results.filter(r => r.status === 'error').length;
        const totalItems = results.length;
        console.info(`Invoice generation complete: ${invoicesCreated}/${totalItems} items invoiced, ${errors} errors for ${monthLabel}`);

        return NextResponse.json({
            success: errors === 0,
            period: `${periodStart} to ${periodEnd}`,
            processed: totalItems,
            invoicesCreated,
            errors,
            results,
        });
    } catch (err) {
        console.error('Invoice generation cron error:', err instanceof Error ? err.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// Vercel Cron invokes paths with GET (sending Authorization: Bearer $CRON_SECRET);
// POST stays for manual runs and the Supabase pg_cron scheduler.
export const GET = POST;
