import type Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { countExtraClients, getClientAllowance } from './extra-clients';

const BILLING_TYPE = 'extra_clients';

export interface ExtraClientResult {
    agencyId: string;
    agencyName: string;
    billingType: typeof BILLING_TYPE;
    status: 'invoiced' | 'already_invoiced' | 'error';
    amount?: number;
}

/**
 * Charge each paying agency for the clients it has beyond its plan, for the month that is
 * starting. Run on the 1st: a client added mid-month is free until the next 1st.
 */
export async function billExtraClients(supabase: SupabaseClient, stripe: Stripe, now: Date): Promise<ExtraClientResult[]> {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const month = monthStart.toISOString().slice(0, 7);
    const monthLabel = monthStart.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

    const { data: agencies, error } = await supabase
        .from('agencies')
        .select('id, name, stripe_customer_id, subscription_id, subscription_status, subscription_price_id, subscription_cancel_at_period_end, subscription_current_period_end')
        .in('subscription_status', ['active', 'trialing'])
        .not('subscription_id', 'is', null)
        .not('stripe_customer_id', 'is', null);
    if (error) throw new Error(`Could not load agencies for extra-client billing: ${error.code}`);

    const results: ExtraClientResult[] = [];
    for (const agency of agencies ?? []) {
        const report = (status: ExtraClientResult['status'], amount?: number) => {
            results.push({ agencyId: agency.id, agencyName: agency.name, billingType: BILLING_TYPE, status, amount });
        };
        try {
            const allowance = getClientAllowance(agency);
            if (!allowance || allowance.extraPrice === null) continue;

            // Cancelled and ending this month: there is no full month left to charge for
            const endsAt = agency.subscription_current_period_end;
            if (agency.subscription_cancel_at_period_end && endsAt && new Date(endsAt) < nextMonthStart) continue;

            const { count, error: countError } = await supabase
                .from('clients')
                .select('id', { count: 'exact', head: true })
                .eq('agency_id', agency.id);
            if (countError || count === null) throw new Error(`Could not count clients: ${countError?.code ?? 'no count'}`);

            const extra = countExtraClients(count, allowance.included);
            if (extra === 0) continue;
            const amount = extra * allowance.extraPrice * 100;

            // Stripe forgets idempotency keys after about a day, so a later rerun has to look for the charge itself
            const recent = await stripe.invoiceItems.list({
                customer: agency.stripe_customer_id,
                created: { gte: monthStart.getTime() / 1000 },
                limit: 100,
            });
            const existing = recent.data.find((item) => item.metadata?.extra_clients_month === month);
            const item = existing ?? await stripe.invoiceItems.create({
                customer: agency.stripe_customer_id,
                subscription: agency.subscription_id,
                amount,
                currency: 'usd',
                description: `${extra} extra client${extra > 1 ? 's' : ''} at $${allowance.extraPrice} each, ${monthLabel}`,
                metadata: { extra_clients_month: month },
            }, { idempotencyKey: `ii-extra-clients-${agency.id}-${month}` });

            // A monthly plan's next bill picks the item up. A yearly plan's could be a year away, so bill it now.
            const billNow = allowance.yearly && !item.invoice;
            if (billNow) {
                await stripe.invoices.create({
                    customer: agency.stripe_customer_id,
                    // Charges the subscription's own card
                    subscription: agency.subscription_id,
                    pending_invoice_items_behavior: 'include',
                    auto_advance: true,
                    collection_method: 'charge_automatically',
                }, { idempotencyKey: `inv-extra-clients-${agency.id}-${month}` });
            }
            if (existing && !billNow) {
                report('already_invoiced');
                continue;
            }
            report('invoiced', item.amount);
            console.info(`[extra_clients] ${agency.name}: ${extra} extra, $${(item.amount / 100).toFixed(2)} for ${monthLabel}`);
        } catch (err) {
            console.error(`Failed to bill extra clients for agency ${agency.id}:`, err instanceof Error ? err.message : 'Unknown error');
            report('error');
        }
    }
    return results;
}
