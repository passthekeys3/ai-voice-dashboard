import type { Metadata } from 'next';

import { requireAuth } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { AverageCards } from '@/components/dashboard/AverageCards';
import { CallsByAgentCard } from '@/components/dashboard/CallsByAgentCard';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { KpiCards } from '@/components/dashboard/KpiCards';
import { getUserPermissions } from '@/lib/permissions';
import { loadCallsByAgent, loadDailyCalls, loadPerformance, parsePeriod } from '@/lib/analytics/performance';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { loadKpisForView } from '@/lib/kpis/load';
import { redirect } from 'next/navigation';

interface Props {
    searchParams: Promise<{ days?: string }>;
}

export const metadata: Metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

export default async function ClientAnalyticsPage({ searchParams }: Props) {
    const user = await requireAuth();
    const permissions = getUserPermissions(user);

    const clientId = user.client?.id;
    if (!permissions.show_analytics || !clientId) {
        redirect('/portal');
    }

    const now = new Date();
    const period = parsePeriod((await searchParams).days, now);
    const timeZone = user.agency.calling_window?.timezone_override || 'America/New_York';

    // The service role skips row-level security: everything below is limited to this client
    const supabase = createServiceClient();
    const { data: agentRows } = await supabase
        .from('agents')
        .select('id, name')
        .eq('agency_id', user.agency.id)
        .eq('client_id', clientId);
    const agents: { id: string; name: string }[] = agentRows ?? [];
    const agentIds = agents.map((a) => a.id);

    const [{ current, previous }, callsPerDay, callsPerAgent] = await Promise.all([
        loadPerformance(supabase, { agentIds, clientId, period }),
        loadDailyCalls(supabase, { agentIds, clientId, period, timeZone, now }),
        loadCallsByAgent(supabase, { agents, clientId, period, now }),
    ]);

    // Custom KPIs the agency set up for this client (or for all clients). Definitions are
    // read server-side with the service role, since clients have no direct access to them;
    // calls are limited to this client's agents and this client_id.
    const kpiEnabled = checkFeatureAccess(
        user.agency.subscription_price_id,
        user.agency.subscription_status,
        'custom_kpis',
        user.agency.beta_ends_at,
    ) === null;
    const { results: kpiResults, truncated: kpisTruncated } = await loadKpisForView({
        supabase,
        agencyId: user.agency.id,
        featureEnabled: kpiEnabled,
        clientId,
        agentIds,
        days: period.days,
        canSeeCosts: permissions.show_costs,
    });

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Analytics"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="text-lg font-semibold">Analytics</h1>
                    <AnalyticsFilters />
                </div>

                <AnalyticsCards current={current} previous={previous} days={period.days} showCosts={permissions.show_costs} />

                {kpiResults.length > 0 && (
                    <div className="space-y-2">
                        <h3 className="text-sm font-semibold">Key metrics</h3>
                        <KpiCards
                            results={kpiResults}
                            truncated={kpisTruncated}
                            comparisonLabel={period.days ? `vs previous ${period.days} days` : undefined}
                        />
                    </div>
                )}

                <div className="grid gap-4 md:grid-cols-7">
                    <UsageChart data={callsPerDay} />
                    <CallsByAgentCard agents={callsPerAgent} />
                </div>

                <AverageCards totals={current} showCosts={permissions.show_costs} />
            </div>
        </div>
    );
}
