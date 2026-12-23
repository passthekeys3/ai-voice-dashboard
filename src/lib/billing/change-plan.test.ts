import { describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { applyPlanChange, preparePlanChange, previewPlanChange, readPlanChoice } from './change-plan';
import { describePlanSwitch } from './describe-plan-switch';

vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_STARTER_MONTHLY', 'price_starter');
vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_GROWTH_MONTHLY', 'price_growth');
vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_GROWTH_YEARLY', 'price_growth_year');
vi.stubEnv('STRIPE_PRICE_SELF_SERVICE_AGENCY_YEARLY', '');
vi.stubEnv('STRIPE_PRICE_METERED_MINUTE', 'price_minutes');

const NOW = new Date('2027-01-10T12:00:00Z');
const SECONDS = NOW.getTime() / 1000;
const growth = { tier: 'growth', planType: 'self_service', interval: 'monthly' } as const;
const starter = { ...growth, tier: 'starter' } as const;

function setup(change: Record<string, unknown> = {}, items = [
    { id: 'si_minutes', price: { id: 'price_minutes', recurring: { usage_type: 'metered' } } },
    { id: 'si_base', price: { id: 'price_starter', recurring: { usage_type: 'licensed' } } },
]) {
    const subscription = { id: 'sub_1', status: 'active', cancel_at_period_end: false, cancel_at: null, items: { data: items }, ...change };
    const update = vi.fn(async (_id: string, _params: Record<string, unknown>) => subscription);
    const createPreview = vi.fn(async (_params: Record<string, unknown>) => ({ amount_due: 5333, total: 5333 }));
    const stripe = { subscriptions: { retrieve: async () => subscription, update }, invoices: { createPreview } } as unknown as Stripe;
    return { stripe, update, createPreview };
}

describe('readPlanChoice', () => {
    it('refuses anything that is not a plan', () => {
        expect(readPlanChoice({ tier: 'growth' })).toEqual(growth);
        for (const body of [{}, { tier: 'free' }, { tier: 'growth', interval: 'weekly' }, { tier: 'growth', planType: 'x' }]) {
            expect(() => readPlanChoice(body)).toThrow('Choose a plan');
        }
    });
});

describe('switching plans', () => {
    it('swaps the plan and leaves call minutes alone', async () => {
        const { stripe } = setup();
        const change = await preparePlanChange(stripe, 'sub_1', growth);
        expect(change.items).toEqual([{ id: 'si_base', price: 'price_growth' }]);
    });

    it('adds call minutes to a subscription that lacks them', async () => {
        const { stripe } = setup({}, [{ id: 'si_base', price: { id: 'price_starter', recurring: { usage_type: 'licensed' } } }]);
        expect((await preparePlanChange(stripe, 'sub_1', growth)).items).toContainEqual({ price: 'price_minutes' });
    });

    it.each([
        ['the plan it already has', {}, starter, 'already on this plan'],
        ['a plan with no price set up', {}, { tier: 'agency', planType: 'self_service', interval: 'yearly' } as const, "isn't available yet"],
        ['an unpaid subscription', { status: 'past_due' }, growth, 'needs attention'],
        ['a subscription set to cancel', { cancel_at_period_end: true }, growth, 'set to cancel'],
    ])('refuses %s', async (_name, change, choice, message) => {
        await expect(preparePlanChange(setup(change).stripe, 'sub_1', choice)).rejects.toThrow(message);
    });

    it('charges exactly what the preview showed, right away', async () => {
        const { stripe, update, createPreview } = setup();
        const change = await preparePlanChange(stripe, 'sub_1', growth);
        const preview = await previewPlanChange(stripe, change, NOW);
        expect(preview).toEqual({ dueNowCents: 5333, creditCents: 0, prorationDate: SECONDS });

        await applyPlanChange(stripe, change, preview.prorationDate, new Date(NOW.getTime() + 60_000));
        const shown = createPreview.mock.calls[0][0].subscription_details;
        const { items, proration_behavior, proration_date, payment_behavior } = update.mock.calls[0][1];
        expect({ items, proration_behavior, proration_date }).toEqual(shown);
        expect(proration_behavior).toBe('always_invoice');
        expect(payment_behavior).toBe('error_if_incomplete');
    });

    it('refuses a price date that would change the charge', async () => {
        const { stripe, update } = setup();
        const change = await preparePlanChange(stripe, 'sub_1', growth);
        for (const date of [undefined, 'now', SECONDS + 86400, SECONDS - 86400, SECONDS - 0.5]) {
            await expect(applyPlanChange(stripe, change, date, NOW)).rejects.toThrow('out of date');
        }
        expect(update).not.toHaveBeenCalled();
    });

    it('says the plan is unchanged when the card is declined', async () => {
        const { stripe, update } = setup();
        update.mockRejectedValueOnce(new Stripe.errors.StripeCardError({ type: 'card_error', message: 'declined' } as never));
        const change = await preparePlanChange(stripe, 'sub_1', growth);
        await expect(applyPlanChange(stripe, change, SECONDS, NOW)).rejects.toMatchObject({ status: 402, message: expect.stringContaining("hasn't changed") });
    });
});

describe('describePlanSwitch', () => {
    it('names the charge for an upgrade', () => {
        const { title, description, actionLabel } = describePlanSwitch(starter, growth, { due_now_cents: 5333, credit_cents: 0 }, 5);
        expect(title).toBe('Switch to Growth, monthly?');
        expect(description).toContain('charged $53.33 today');
        expect(description).toContain('$147 a month');
        expect(description).not.toMatch(/extra clients|stop working/);
        expect(actionLabel).toBe('Pay $53.33 and switch');
    });

    it('warns about credit, extra clients and lost features on a downgrade', () => {
        const { description, actionLabel } = describePlanSwitch(growth, starter, { due_now_cents: 0, credit_cents: 4000 }, 5);
        expect(description).toContain('You pay nothing today. $40 for unused time');
        expect(description).toContain('extra clients add $30 a month');
        expect(description).toContain("aren't in Starter stop working");
        expect(actionLabel).toBe('Switch plan');
    });

    it('explains the new billing date when moving to yearly', () => {
        const { description } = describePlanSwitch(growth, { ...growth, interval: 'yearly' }, { due_now_cents: 137000, credit_cents: 0 }, 2);
        expect(description).toContain('charged $1,370 today');
        expect(description).toContain('billing date moves to today');
        expect(description).toContain('renews at $1,470 a year');
    });
});
