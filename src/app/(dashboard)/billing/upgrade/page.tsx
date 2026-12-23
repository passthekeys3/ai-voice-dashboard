import { UpgradePlans } from '@/components/dashboard/UpgradePlans';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { createAuthClient } from '@/lib/supabase/server';

export default async function UpgradePage() {
    // The plan they picked on the pricing page before signing up, if any
    const { data: { user } } = await (await createAuthClient()).auth.getUser();
    return <UpgradePlans picked={cleanIntent(user?.user_metadata).plan_choice} />;
}
