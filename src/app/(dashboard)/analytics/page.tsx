import type { Metadata } from 'next';

import { requireAuth, isAgencyAdmin } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { AverageCards } from '@/components/dashboard/AverageCards';
import { CallsByAgentCard } from '@/components/dashboard/CallsByAgentCard';
import { SectionTabs } from '@/components/dashboard/SectionTabs';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { KpiCards } from '@/components/dashboard/KpiCards';
import { KpiManager } from '@/components/dashboard/KpiManager';
import { TierGate } from '@/components/ui/tier-gate';
import { loadCallsByAgent, loadDailyCalls, loadPerformance, parsePeriod } from '@/lib/analytics/performance';
import { checkFeatureAccess, getAgencyTier } from '@/lib/billing/tiers';
import { loadKpisForView } from '@/lib/kpis/load';
import { redirect } from 'next/navigation';

interface Props {
    searchParams: Promise<{ days?: string; client_id?: string }>;
}

export const metadata: Metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

export default async function AnalyticsPage({ searchParams }: Props) {
    const user = await requireAuth();
    // This page reads with the service role: agency staff only
    if (!isAgencyAdmin(user)) {
        redirect('/portal/analytics');
    }

    const params = await searchParams;
    const now = new Date();
    const period = parsePeriod(params.days, now);
    const supabase = createServiceClient();

    // One client at a time; the id is only trusted once it is confirmed to be this agency's
    const [{ data: clientRows }, { data: agentRows }] = await Promise.all([
        supabase.from('clients').select('id, name').eq('agency_id', user.agency.id).order('name'),
        supabase.from('agents').select('id, name').eq('agency_id', user.agency.id),
    ]);
    const clients: { id: string; name: string }[] = clientRows ?? [];
    const agents: { id: string; name: string }[] = agentRows ?? [];
    const agentIds = agents.map((a) => a.id);
    const clientId = clients.find((c) => c.id === params.client_id)?.id;
    const timeZone = user.agency.calling_window?.timezone_override || 'America/New_York';

    const [{ current, previous }, callsPerDay, callsPerAgent] = await Promise.all([
        loadPerformance(supabase, { agentIds, clientId, period }),
        loadDailyCalls(supabase, { agentIds, clientId, period, timeZone, now }),
        loadCallsByAgent(supabase, { agents, clientId, period, now }),
    ]);

    // ── Custom KPIs (Growth plan and up) ─────────────────────────────────────
    const kpiEnabled = checkFeatureAccess(
        user.agency.subscription_price_id,
        user.agency.subscription_status,
        'custom_kpis',
        user.agency.beta_ends_at,
    ) === null;
    const kpiTier = getAgencyTier(user.agency);
    const { allKpis, results: kpiResults, truncated: kpisTruncated } = await loadKpisForView({
        supabase,
        agencyId: user.agency.id,
        featureEnabled: kpiEnabled,
        clientId,
        agentIds,
        days: period.days,
        canSeeCosts: true,
    });
    const hiddenClientKpis = !clientId && allKpis.some((k) => k.client_id !== null);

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
                    <h2 className="text-lg font-semibold">Analytics</h2>
                    <div className="flex flex-wrap items-center gap-2">
                        {kpiEnabled && <KpiManager kpis={allKpis} clients={clients} agents={agents} />}
                        <AnalyticsFilters clients={clients} selectedClientId={clientId} />
                    </div>
                </div>

                <AnalyticsCards current={current} previous={previous} days={period.days} showCosts isStaff />

                {/* Custom KPIs */}
                {kpiEnabled ? (
                    <>
                        {kpiResults.length > 0 && (
                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">Custom KPIs</h3>
                                <KpiCards
                                    results={kpiResults}
                                    truncated={kpisTruncated}
                                    comparisonLabel={period.days ? `vs previous ${period.days} days` : undefined}
                                />
                            </div>
                        )}
                        {allKpis.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                Track the numbers each client cares about, like appointments booked or qualified-lead rate.
                                Use <span className="font-medium text-foreground">Manage KPIs</span> to add your first one.
                            </p>
                        )}
                        {hiddenClientKpis && (
                            <p className="text-xs text-muted-foreground">
                                Some KPIs are set for a single client. Choose that client above to see them.
                            </p>
                        )}
                    </>
                ) : (
                    <TierGate currentTier={kpiTier} requiredFeature="custom_kpis">
                        {null}
                    </TierGate>
                )}

                <div className="grid gap-4 md:grid-cols-7">
                    <UsageChart data={callsPerDay} />
                    <CallsByAgentCard agents={callsPerAgent} />
                </div>

                <AverageCards totals={current} showCosts />
            </div>
        </div>
    );
}
