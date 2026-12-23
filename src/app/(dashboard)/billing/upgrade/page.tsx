import { UpgradePlans } from '@/components/dashboard/UpgradePlans';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { createAuthClient } from '@/lib/supabase/server';

export default async function UpgradePage() {
    const supabase = await createAuthClient();
    const [{ data: { user } }, { count }] = await Promise.all([
        supabase.auth.getUser(),
        // Row level security limits this to the user's own agency
        supabase.from('clients').select('id', { count: 'exact', head: true }),
    ]);
    // plan_choice is the plan they picked on the pricing page before signing up, if any
    return <UpgradePlans picked={cleanIntent(user?.user_metadata).plan_choice} clientCount={count ?? 0} />;
}
