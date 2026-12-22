import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import Stripe from 'stripe';
import { createServiceClient } from '@/lib/supabase/server';
import { getStripe } from '@/lib/stripe';
import { processStripeEvent } from '@/lib/billing/process-stripe-event';

const webhookSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;

/**
 * Handle Stripe Connect webhook events.
 *
 * These are events from connected accounts (agencies' Express accounts).
 * Each event includes an `account` field identifying the connected account.
 */
export async function POST(request: NextRequest) {
    try {
        if (!webhookSecret) {
            console.error('STRIPE_CONNECT_WEBHOOK_SECRET not configured');
            return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
        }

        const body = await request.text();
        const headersList = await headers();
        const signature = headersList.get('stripe-signature');

        if (!signature) {
            return NextResponse.json({ error: 'No signature' }, { status: 400 });
        }

        const stripe = getStripe();
        let event: Stripe.Event;

        try {
            event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
        } catch (err) {
            console.error('Stripe Connect webhook signature verification failed:', err instanceof Error ? err.message : 'Unknown error');
            return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
        }

        // Acknowledge but do not process other event types
        const HANDLED_EVENTS = new Set([
            'account.updated',
            'account.application.deauthorized',
            'invoice.paid',
            'invoice.payment_failed',
        ]);

        if (!HANDLED_EVENTS.has(event.type)) {
            console.info(`Unhandled Stripe Connect event type: ${event.type}`);
            return NextResponse.json({ received: true });
        }

        return await processStripeEvent(event.id, async () => {
            const supabase = createServiceClient();

            switch (event.type) {
                case 'account.updated': {
                    const account = event.data.object as Stripe.Account;

                    // Update agency's Connect status
                    const { error } = await supabase
                        .from('agencies')
                        .update({
                            stripe_connect_charges_enabled: account.charges_enabled,
                            stripe_connect_payouts_enabled: account.payouts_enabled,
                            stripe_connect_onboarding_complete: account.details_submitted,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('stripe_connect_account_id', account.id);

                    if (error) throw new Error(`Failed to update Connect status for account ${account.id}: ${error.code}`);
                    console.info(`Connect account ${account.id} updated: charges=${account.charges_enabled}, payouts=${account.payouts_enabled}`);
                    return;
                }

                case 'account.application.deauthorized': {
                    // Agency disconnected from their Stripe dashboard
                    const account = event.account as string;

                    // Look up the agency
                    const { data: agency, error: lookupError } = await supabase
                        .from('agencies')
                        .select('id')
                        .eq('stripe_connect_account_id', account)
                        .maybeSingle();

                    if (lookupError) throw new Error(`Agency lookup failed: ${lookupError.code}`);

                    if (agency) {
                        // Clear client Stripe customer IDs (those customers no longer exist).
                        // Done first: a retry finds the agency by the account ID cleared below.
                        const { error: clientsError } = await supabase
                            .from('clients')
                            .update({ stripe_customer_id: null })
                            .eq('agency_id', agency.id)
                            .not('stripe_customer_id', 'is', null);

                        if (clientsError) throw new Error(`Failed to clear client customer IDs: ${clientsError.code}`);

                        // Clear Connect fields
                        const { error: agencyError } = await supabase
                            .from('agencies')
                            .update({
                                stripe_connect_account_id: null,
                                stripe_connect_onboarding_complete: false,
                                stripe_connect_charges_enabled: false,
                                stripe_connect_payouts_enabled: false,
                                updated_at: new Date().toISOString(),
                            })
                            .eq('id', agency.id);

                        if (agencyError) throw new Error(`Failed to clear Connect fields: ${agencyError.code}`);

                        console.info(`Connect account ${account} deauthorized for agency ${agency.id}`);
                    }
                    return;
                }

                case 'invoice.paid': {
                    // Invoice paid on a connected account — log success
                    const invoice = event.data.object as Stripe.Invoice;
                    const connectedAccountId = event.account;
                    console.info(`Connect invoice ${invoice.id} paid on account ${connectedAccountId}: $${((invoice.amount_paid || 0) / 100).toFixed(2)}`);

                    // Optionally send Slack notification
                    if (connectedAccountId) {
                        const { data: agency, error: lookupError } = await supabase
                            .from('agencies')
                            .select('id, name, integrations')
                            .eq('stripe_connect_account_id', connectedAccountId)
                            .maybeSingle();

                        if (lookupError) throw new Error(`Agency lookup failed: ${lookupError.code}`);

                        // Sent only after the event is recorded, so a retry can't notify twice
                        if (agency) return async () => {
                            const slackConfig = (agency.integrations as Record<string, unknown> | null)?.slack as { enabled?: boolean; webhook_url?: string } | undefined;
                            if (slackConfig?.enabled && slackConfig.webhook_url) {
                                try {
                                    const { sendSlackMessage } = await import('@/lib/integrations/slack');
                                    await sendSlackMessage(slackConfig.webhook_url, {
                                        text: `Client payment received: $${((invoice.amount_paid || 0) / 100).toFixed(2)}`,
                                        blocks: [
                                            {
                                                type: 'section',
                                                text: {
                                                    type: 'mrkdwn',
                                                    text: `:white_check_mark: *Client Payment Received*\nAmount: $${((invoice.amount_paid || 0) / 100).toFixed(2)}\nInvoice: ${invoice.id}`,
                                                },
                                            },
                                        ],
                                    });
                                } catch (err) {
                                    console.error('Failed to send Slack notification for Connect invoice:', err instanceof Error ? err.message : 'Unknown error');
                                }
                            }
                        };
                    }
                    return;
                }

                case 'invoice.payment_failed': {
                    // Payment failed on a connected account
                    const invoice = event.data.object as Stripe.Invoice;
                    const connectedAccountId = event.account;
                    console.warn(`Connect invoice ${invoice.id} payment failed on account ${connectedAccountId}`);

                    // Send Slack notification
                    if (connectedAccountId) {
                        const { data: agency, error: lookupError } = await supabase
                            .from('agencies')
                            .select('id, name, integrations')
                            .eq('stripe_connect_account_id', connectedAccountId)
                            .maybeSingle();

                        if (lookupError) throw new Error(`Agency lookup failed: ${lookupError.code}`);

                        // Sent only after the event is recorded, so a retry can't notify twice
                        if (agency) return async () => {
                            const slackConfig = (agency.integrations as Record<string, unknown> | null)?.slack as { enabled?: boolean; webhook_url?: string } | undefined;
                            if (slackConfig?.enabled && slackConfig.webhook_url) {
                                try {
                                    const { sendSlackMessage, buildAlertPayload } = await import('@/lib/integrations/slack');
                                    const amountDue = invoice.amount_due ? `$${(invoice.amount_due / 100).toFixed(2)}` : 'unknown amount';
                                    const payload = buildAlertPayload(
                                        'Client Payment Failed',
                                        `A client invoice payment of ${amountDue} failed. The client may need to update their payment method.`
                                    );
                                    await sendSlackMessage(slackConfig.webhook_url, payload);
                                } catch (err) {
                                    console.error('Failed to send Slack notification for Connect payment failure:', err instanceof Error ? err.message : 'Unknown error');
                                }
                            }
                        };
                    }
                    return;
                }
            }
        });
    } catch (error) {
        console.error('Stripe Connect webhook error:', error instanceof Error ? error.message : 'Unknown error');
        // A non-2xx makes Stripe deliver the event again
        return NextResponse.json({ error: 'Processing error' }, { status: 500 });
    }
}
