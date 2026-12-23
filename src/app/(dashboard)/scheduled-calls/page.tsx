import type { Metadata } from 'next';
import Link from 'next/link';

import { requireAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { SectionTabs } from '@/components/dashboard/SectionTabs';
import { ScheduledCallsList } from '@/components/dashboard/ScheduledCallsList';
import { ScheduleCallButton } from '@/components/dashboard/ScheduleCallButton';

export const metadata: Metadata = { title: 'Scheduled calls' };

export default async function ScheduledCallsPage() {
    const user = await requireAgencyAdmin();
    const supabase = await createClient();

    // Fetch scheduled calls
    const { data: scheduledCalls } = await supabase
        .from('scheduled_calls')
        .select('*, agent:agents(name, external_id)')
        .eq('agency_id', user.agency.id)
        .is('campaign_id', null) // campaign calls are shown on their campaign's page
        .order('scheduled_at', { ascending: true });

    // Fetch agents for the schedule form
    const { data: agents } = await supabase
        .from('agents')
        .select('id, name')
        .eq('agency_id', user.agency.id)
        .order('name');

    // Separate upcoming and past calls
    const upcomingCalls = scheduledCalls?.filter(c =>
        c.status === 'pending' || c.status === 'in_progress'
    ) || [];
    const pastCalls = scheduledCalls?.filter(c =>
        c.status === 'completed' || c.status === 'failed' || c.status === 'cancelled'
    ) || [];

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <SectionTabs section="outbound" label="Outbound pages" />
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-lg font-semibold">Scheduled calls</h1>
                        <p className="text-sm text-muted-foreground">
                            Numbers on your <Link href="/do-not-call" className="underline underline-offset-4 hover:text-foreground">do-not-call list</Link> are never dialed.
                        </p>
                    </div>
                    <ScheduleCallButton agents={agents || []} />
                </div>

                <ScheduledCallsList
                    upcomingCalls={upcomingCalls}
                    pastCalls={pastCalls}
                />
            </div>
        </div>
    );
}
