import type { Metadata } from 'next';

import { requireAuth, isAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { CallsPageClient } from '@/components/dashboard/CallsPageClient';
import { ExportCallsButton } from '@/components/dashboard/ExportCallsButton';
import { getUserPermissions } from '@/lib/permissions';
import type { Call } from '@/types';

export const metadata: Metadata = { title: 'Call history' };

export default async function CallsPage() {
    const user = await requireAuth();
    const supabase = await createClient();
    const isAdmin = isAgencyAdmin(user);
    const permissions = getUserPermissions(user);

    // Fetch initial page of calls for SSR
    let query = supabase
        .from('calls')
        .select('*, agents!inner(name, provider, agency_id), clients(name)')
        .eq('agents.agency_id', user.agency.id)
        .order('started_at', { ascending: false })
        .limit(25);

    if (!isAdmin && user.client) {
        query = query.eq('client_id', user.client.id);
    }

    const { data: calls } = await query;

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-lg font-semibold">Call history</h1>
                    {(isAdmin || permissions.can_export_calls) && <ExportCallsButton />}
                </div>

                <CallsPageClient
                    initialCalls={(calls || []) as (Call & { agents: { name: string; provider: string } })[]}
                    showCosts={permissions.show_costs}
                    showTranscripts={permissions.show_transcripts}
                    allowPlayback={permissions.allow_playback}
                    showClient={isAdmin}
                />
            </div>
        </div>
    );
}
