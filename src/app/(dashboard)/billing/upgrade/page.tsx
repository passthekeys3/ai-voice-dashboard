import { UpgradePlans } from '@/components/dashboard/UpgradePlans';
import { getCurrentUser } from '@/lib/auth';
import { getTierFromPriceId, isYearlyPriceId } from '@/lib/billing/tiers';
import { cleanIntent, type PlanChoice } from '@/lib/onboarding/signup-intent';
import { createAuthClient } from '@/lib/supabase/server';

export default async function UpgradePage() {
    const supabase = await createAuthClient();
    const [{ data: { user } }, { count }, account] = await Promise.all([
        supabase.auth.getUser(),
        // Row level security limits this to the user's own agency
        supabase.from('clients').select('id', { count: 'exact', head: true }),
        getCurrentUser(),
    ]);

    // Set only for a live Stripe subscription, which is switched instead of bought again
    let current: PlanChoice | undefined;
    const agency = account?.agency;
    if (agency?.subscription_id && ['active', 'trialing'].includes(agency.subscription_status ?? '')) {
        const plan = getTierFromPriceId(agency.subscription_price_id || '');
        if (plan) current = { ...plan, interval: isYearlyPriceId(agency.subscription_price_id || '') ? 'yearly' : 'monthly' };
    }

    // plan_choice is the plan they picked on the pricing page before signing up, if any
    return <UpgradePlans picked={cleanIntent(user?.user_metadata).plan_choice} current={current} clientCount={count ?? 0} />;
}
