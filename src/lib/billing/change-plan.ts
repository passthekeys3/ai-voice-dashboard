/** Moving a paying agency to another plan: what it costs today, and making the change. */

import Stripe from 'stripe';
import type { PlanType } from '@/types/database';
import type { PlanChoice } from '@/lib/onboarding/signup-intent';
import { ServiceError } from '@/lib/service-error';
import { getMeteredPriceId, getPriceId, getTierConfig } from './tiers';

export interface PlanChange {
    subscription: Stripe.Subscription;
    items: { id?: string; price: string }[];
    priceId: string;
    planType: PlanType;
    planName: string;
    metadata: Record<string, string>;
}

export interface PlanChangePreview {
    /** Charged to the card straight away */
    dueNowCents: number;
    /** Unused time on the old plan, kept as credit toward later bills */
    creditCents: number;
    /** Sent back with the change so the charge matches this preview */
    prorationDate: number;
}

/** How long a previewed price can be used */
const PREVIEW_SECONDS = 60 * 60;

export function readPlanChoice(body: Record<string, unknown>): PlanChoice {
    const { tier, planType = 'self_service', interval = 'monthly' } = body;
    if (!['starter', 'growth', 'agency'].includes(tier as string)
        || !['self_service', 'managed'].includes(planType as string)
        || !['monthly', 'yearly'].includes(interval as string)) {
        throw new ServiceError(400, 'Choose a plan from the list.');
    }
    return { tier, planType, interval } as PlanChoice;
}

/** Checks that the subscription can move to the chosen plan, and works out its new items. */
export async function preparePlanChange(stripe: Stripe, subscriptionId: string, choice: PlanChoice): Promise<PlanChange> {
    const { tier, planType, interval } = choice;
    const priceId = getPriceId(tier, planType, interval);
    const plan = getTierConfig(tier, planType);
    if (!priceId || !plan) throw new ServiceError(400, `The ${interval} price for this plan isn't available yet.`);

    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (!['active', 'trialing'].includes(subscription.status)) {
        throw new ServiceError(400, 'Your last payment needs attention first. Go to Billing and choose Update Payment Method.');
    }
    if (subscription.cancel_at_period_end || subscription.cancel_at) {
        throw new ServiceError(400, 'Your plan is set to cancel. Go to Billing, choose Manage Subscription and renew it, then switch plans.');
    }

    const isMetered = (item: Stripe.SubscriptionItem) => item.price.recurring?.usage_type === 'metered';
    const base = subscription.items.data.find((item) => !isMetered(item));
    if (!base) throw new ServiceError(400, "We couldn't find your current plan. Email us and we'll switch it for you.");
    if (base.price.id === priceId) throw new ServiceError(400, "You're already on this plan.");

    const items: PlanChange['items'] = [{ id: base.id, price: priceId }];
    const meteredPriceId = getMeteredPriceId();
    if (meteredPriceId && !subscription.items.data.some(isMetered)) items.push({ price: meteredPriceId });

    return {
        subscription,
        items,
        priceId,
        planType,
        planName: plan.name,
        metadata: { plan_tier: tier, plan_type: planType, billing_interval: interval },
    };
}

/** What Stripe would charge if the change happened now. */
export async function previewPlanChange(stripe: Stripe, change: PlanChange, now = new Date()): Promise<PlanChangePreview> {
    const prorationDate = Math.floor(now.getTime() / 1000);
    const invoice = await stripe.invoices.createPreview({
        subscription: change.subscription.id,
        subscription_details: { items: change.items, proration_behavior: 'always_invoice', proration_date: prorationDate },
    });
    return { dueNowCents: invoice.amount_due, creditCents: Math.max(0, -invoice.total), prorationDate };
}

/** Makes the change and charges the difference at once. If the card is declined, nothing changes. */
export async function applyPlanChange(
    stripe: Stripe,
    change: PlanChange,
    prorationDate: unknown,
    now = new Date(),
): Promise<Stripe.Subscription> {
    // Any other date would change how much of the old and new plan is charged for
    const nowSeconds = Math.floor(now.getTime() / 1000);
    if (!Number.isInteger(prorationDate) || (prorationDate as number) > nowSeconds || (prorationDate as number) < nowSeconds - PREVIEW_SECONDS) {
        throw new ServiceError(409, 'This price is out of date. Choose the plan again to see the current one.');
    }
    try {
        return await stripe.subscriptions.update(change.subscription.id, {
            items: change.items,
            metadata: change.metadata,
            // create_prorations would leave the difference unpaid until the next bill, up to a year away
            proration_behavior: 'always_invoice',
            proration_date: prorationDate as number,
            payment_behavior: 'error_if_incomplete',
        });
    } catch (error) {
        if (error instanceof Stripe.errors.StripeCardError || (error instanceof Stripe.errors.StripeError && error.statusCode === 402)) {
            throw new ServiceError(402, "Your card wasn't charged, so your plan hasn't changed. Go to Billing and choose Manage Subscription to update your card, then try again.");
        }
        throw error;
    }
}
