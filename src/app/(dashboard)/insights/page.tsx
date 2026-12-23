import type { Metadata } from 'next';

import { requireAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { Header } from '@/components/dashboard/Header';
import { InsightsDashboard } from '@/components/dashboard/InsightsDashboard';
import { SectionTabs } from '@/components/dashboard/SectionTabs';
import { parsePeriod } from '@/lib/analytics/performance';

interface Props {
    searchParams: Promise<{ days?: string; client_id?: string }>;
}

export const metadata: Metadata = { title: 'Analytics: conversations' };

export default async function InsightsPage({ searchParams }: Props) {
    const user = await requireAgencyAdmin();
    const params = await searchParams;
    const supabase = await createClient();
    const { data } = await supabase.from('clients').select('id, name').eq('agency_id', user.agency.id).order('name');
    const clients: { id: string; name: string }[] = data ?? [];
    const clientId = clients.find((c) => c.id === params.client_id)?.id;
    const { days } = parsePeriod(params.days, new Date());

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Analytics"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <SectionTabs section="analytics" label="Analytics pages" keep={['days', 'client_id']} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold">Conversations</h2>
                    <AnalyticsFilters clients={clients} selectedClientId={clientId} />
                </div>
                <InsightsDashboard days={days} clientId={clientId} />
            </div>
        </div>
    );
}
