/** Clients beyond the number a plan includes: whether they can be added, and what they cost. */

import { BETA_PRICE_ID, TRIAL_PRICE_ID, getTierConfig, getTierFromPriceId, isYearlyPriceId } from './tiers';

export interface ClientAllowance {
    /** Clients the plan includes */
    included: number;
    /** Dollars a month for each client beyond that. Null when the agency has no paid plan to add the cost to. */
    extraPrice: number | null;
    /** Yearly plans are charged on the 1st; monthly plans on their next bill */
    yearly: boolean;
}

export interface PlanFields {
    subscription_id?: string | null;
    subscription_price_id?: string | null;
    subscription_status?: string | null;
}

/** Null when the agency has no known plan, which means no limit. */
export function getClientAllowance(agency: PlanFields): ClientAllowance | null {
    const priceId = agency.subscription_price_id || '';
    const plan = getTierFromPriceId(priceId);
    const limits = plan && getTierConfig(plan.tier, plan.planType)?.limits;
    if (!limits) return null;

    const paying = !!agency.subscription_id
        && priceId !== BETA_PRICE_ID && priceId !== TRIAL_PRICE_ID
        && ['active', 'trialing'].includes(agency.subscription_status ?? '');
    return {
        included: limits.maxClients,
        extraPrice: paying ? limits.additionalClientPrice : null,
        yearly: isYearlyPriceId(priceId),
    };
}

/** Every client counts, active or not: inactive ones keep their agents and portal. */
export function countExtraClients(clientCount: number, included: number): number {
    return Math.max(0, clientCount - included);
}
