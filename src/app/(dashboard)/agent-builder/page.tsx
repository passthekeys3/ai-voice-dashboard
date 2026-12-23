import type { Metadata } from 'next';

import { requireAuth, isAgencyAdmin } from '@/lib/auth';
import { createAuthClient, createClient, createServiceClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { getUserPermissions } from '@/lib/permissions';
import { Header } from '@/components/dashboard/Header';
import { AgentBuilder } from '@/components/dashboard/AgentBuilder';
import { VOICE_PROVIDERS } from '@/lib/constants/config';
import { cleanIntent } from '@/lib/onboarding/signup-intent';
import { resolveProviderApiKeys } from '@/lib/providers/resolve-keys';

export const metadata: Metadata = { title: 'AI Agent Builder' };

export default async function AgentBuilderPage() {
    const user = await requireAuth();
    const permissions = getUserPermissions(user);

    // Agency admins and clients with can_create_agents permission can access
    if (!isAgencyAdmin(user) && !permissions.can_create_agents) {
        redirect('/agents');
    }

    const supabase = await createClient();

    // Load data needed for the builder
    const [clientsResult, phoneNumbersResult] = await Promise.all([
        supabase
            .from('clients')
            .select('id, name, retell_api_key, vapi_api_key, bland_api_key, elevenlabs_api_key')
            .eq('agency_id', user.agency.id)
            .order('name'),
        supabase
            .from('phone_numbers')
            .select('id, phone_number, nickname, agent_id')
            .eq('agency_id', user.agency.id)
            .eq('status', 'active')
            .is('agent_id', null), // Only unassigned numbers
    ]);

    const context = {
        hasGHL: !!user.agency.integrations?.ghl?.enabled,
        hasHubSpot: !!user.agency.integrations?.hubspot?.enabled,
        hasGCal: !!user.agency.integrations?.google_calendar?.enabled,
        hasCalendly: !!user.agency.integrations?.calendly?.enabled,
        hasSlack: !!user.agency.integrations?.slack?.enabled,
    };

    // Every provider they can create on, including a workspace we gave them
    const keys = await resolveProviderApiKeys(createServiceClient(), user.agency.id);
    const availableProviders = VOICE_PROVIDERS.filter(p => !!keys[`${p}_api_key`]);
    // Managed customers never add a key: we provide their workspace
    const needsProvider = isAgencyAdmin(user) && availableProviders.length === 0 && user.agency.plan_type !== 'managed';

    // What they described on the homepage before signing up
    const { data: { user: authUser } } = await (await createAuthClient()).auth.getUser();
    const initialPrompt = user.isImpersonating ? undefined : cleanIntent(authUser?.user_metadata).builder_prompt;

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Agent Builder"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <AgentBuilder
                clients={(clientsResult.data || []).map(c => ({
                    id: c.id,
                    name: c.name,
                    hasRetellKey: !!c.retell_api_key,
                    hasVapiKey: !!c.vapi_api_key,
                    hasBlandKey: !!c.bland_api_key,
                }))}
                phoneNumbers={phoneNumbersResult.data || []}
                context={context}
                availableProviders={availableProviders}
                agencyId={user.agency.id}
                needsProvider={needsProvider}
                initialPrompt={initialPrompt}
            />
        </div>
    );
}
