import { requireAuth, isAgencyAdmin } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { createAuthClient } from '@/lib/supabase/server';
import { getPoolKey } from '@/lib/providers/retell-pool';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { OnboardingWizard } from '@/components/dashboard/OnboardingWizard';

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
    const user = await requireAuth();

    // Only agency admins can complete onboarding
    if (!isAgencyAdmin(user)) {
        redirect('/');
    }

    // Set up already if they have an API key, or if we provide the workspace
    const isOnboarded = user.agency.plan_type === 'managed' || !!user.agency.retell_api_key || !!user.agency.vapi_api_key || !!user.agency.bland_api_key || !!user.agency.elevenlabs_api_key
        || !!(await getPoolKey(user.agency.id));

    const { data: { user: authUser } } = await (await createAuthClient()).auth.getUser();

    return (
        <div className="min-h-screen bg-background flex items-center justify-center p-4">
            <div>
                <OnboardingWizard
                    agency={{ name: user.agency.name }}
                    userName={user.profile.full_name}
                    isOnboarded={isOnboarded}
                    startAtProvider={(await searchParams).step === 'provider'}
                    builderPrompt={user.isImpersonating ? undefined : cleanIntent(authUser?.user_metadata).builder_prompt}
                    askHeardFrom={!user.isImpersonating && !!authUser && !authUser.user_metadata?.heard_from}
                />
            </div>
        </div>
    );
}
