import type { PlanChoice } from '@/lib/onboarding/signup-intent';
import { countExtraClients } from './extra-clients';
import { getTierConfig } from './tiers';

const ORDER = ['starter', 'growth', 'agency'];
const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** The question to ask before switching plans, with the real cost in it. */
export function describePlanSwitch(
    from: PlanChoice,
    to: PlanChoice,
    price: { due_now_cents: number; credit_cents: number },
    clientCount: number,
): { title: string; description: string; actionLabel: string } {
    const plan = getTierConfig(to.tier, to.planType)!;
    const newInterval = from.interval !== to.interval;
    const { due_now_cents: due, credit_cents: credit } = price;
    const text: string[] = [];

    if (due > 0) {
        text.push(`Your card is charged ${dollars(due)} today.`);
        text.push(newInterval
            ? `That's the new plan from today, less the unused time on your old one, and your billing date moves to today.`
            : `That's the difference for the rest of this billing period, plus anything already waiting for your next bill.`);
    } else {
        text.push('You pay nothing today.');
        if (credit > 0) text.push(`${dollars(credit)} for unused time on your old plan goes toward your next bills.`);
        if (newInterval) text.push('Your billing date moves to today.');
    }
    text.push(to.interval === 'yearly' ? `The plan then renews at $${plan.yearlyPrice.toLocaleString('en-US')} a year.` : `The plan is $${plan.monthlyPrice} a month.`);

    const extra = countExtraClients(clientCount, plan.limits.maxClients);
    if (extra > 0) {
        text.push(`It includes ${plan.limits.maxClients} clients and you have ${clientCount}, so extra clients add $${extra * plan.limits.additionalClientPrice} a month.`);
    }
    if (ORDER.indexOf(to.tier) < ORDER.indexOf(from.tier)) {
        text.push(`Features that aren't in ${plan.displayName} stop working right away.`);
    }

    return {
        title: `Switch to ${plan.displayName}, ${to.interval}?`,
        description: text.join(' '),
        actionLabel: due > 0 ? `Pay ${dollars(due)} and switch` : 'Switch plan',
    };
}
