import { getPoolKey } from '@/lib/providers/retell-pool';
import type { Metadata } from 'next';

import { redirect } from 'next/navigation';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { requireAuth, isAgencyAdmin, isBillingAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { ClientResultsCard } from '@/components/dashboard/ClientResultsCard';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { CallsTable } from '@/components/dashboard/CallsTable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SetupChecklist } from '@/components/dashboard/SetupChecklist';
import { SampleDashboard } from '@/components/dashboard/SampleDashboard';
import { loadDailyCalls, loadPerformance, parsePeriod } from '@/lib/analytics/performance';
import { shouldRedirectToOnboarding, shouldShowSampleData } from '@/lib/onboarding/redirect';
import { loadSetupChecklist } from '@/lib/onboarding/checklist-data';
import { getSampleDashboardData } from '@/lib/onboarding/sample-data';
import { ONBOARDING_SKIPPED_COOKIE, SETUP_CHECKLIST_DISMISSED_COOKIE } from '@/lib/onboarding/cookies';
import type { Call } from '@/types';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

interface Props {
    searchParams: Promise<{ days?: string }>;
}

export default async function DashboardPage({ searchParams }: Props) {
    const user = await requireAuth();
    if (!isAgencyAdmin(user)) {
        redirect('/portal');
    }
    const supabase = await createClient();

    // Managed customers never add a key: we provide their workspace
    const hasApiKey = user.agency.plan_type === 'managed'
        || !!(user.agency.retell_api_key || user.agency.vapi_api_key || user.agency.bland_api_key || user.agency.elevenlabs_api_key)
        || !!(await getPoolKey(user.agency.id));

    // Load agents first: agencies on client-level or platform keys have agents but no agency key
    const { data: agents, error: agentsError } = await supabase
        .from('agents')
        .select('id, name, provider')
        .eq('agency_id', user.agency.id);

    const agentIds = agents?.map(a => a.id) || [];
    // null = unknown (query failed)
    const agentCount = agentsError || !agents ? null : agents.length;

    // These cookies only change what is displayed; nothing security-related depends on them.
    const cookieStore = await cookies();
    const skipped = cookieStore.get(ONBOARDING_SKIPPED_COOKIE)?.value === '1';
    const checklistDismissed = cookieStore.get(SETUP_CHECKLIST_DISMISSED_COOKIE)?.value === '1';

    // Send new agency admins to onboarding unless they chose to skip it
    if (shouldRedirectToOnboarding({ isAdmin: true, hasProviderKey: hasApiKey, agentCount, skipped })) {
        redirect('/onboarding');
    }

    // Setup checklist and sample preview are for the agency owner only
    const isOwner = isBillingAdmin(user);
    const showChecklist = isOwner && !checklistDismissed;

    if (shouldShowSampleData({ isAdmin: isOwner, hasProviderKey: hasApiKey, agentCount, skipped })) {
        const checklist = showChecklist
            ? await loadSetupChecklist(supabase, {
                agencyId: user.agency.id,
                hasProviderKey: false,
                agentCount: 0,
                knownHasCalls: false,
            })
            : null;
        const sample = getSampleDashboardData(new Date(), user.agency.calling_window?.timezone_override || 'America/New_York');

        return (
            <div className="flex flex-col h-full">
                <Header
                    userName={user.profile.full_name}
                    userEmail={user.email}
                    userAvatar={user.profile.avatar_url}
                />
                <div className="flex-1 p-4 sm:p-6 space-y-5 sm:space-y-6">
                    <h2 className="text-lg font-semibold">Dashboard</h2>
                    {checklist && !checklist.allDone && (
                        <SetupChecklist steps={checklist.steps} completedCount={checklist.completedCount} />
                    )}
                    <SampleDashboard data={sample} />
                </div>
            </div>
        );
    }

    const now = new Date();
    const period = parsePeriod((await searchParams).days, now);
    const timeZone = user.agency.calling_window?.timezone_override || 'America/New_York';

    const [{ data: recentCalls }, { data: clients }, performance, callsPerDay] = await Promise.all([
        supabase
            .from('calls')
            .select('*, agents(name, provider), clients(name)')
            // No agents means no calls: always filter, never fall back to an unscoped query
            .in('agent_id', agentIds)
            .order('started_at', { ascending: false })
            .limit(5),
        supabase.from('clients').select('id, name').eq('agency_id', user.agency.id),
        loadPerformance(supabase, { agentIds, period }),
        loadDailyCalls(supabase, { agentIds, period, timeZone, now }),
    ]);

    const checklist = showChecklist
        ? await loadSetupChecklist(supabase, {
            agencyId: user.agency.id,
            hasProviderKey: hasApiKey,
            agentCount,
            knownHasCalls: (recentCalls?.length ?? 0) > 0,
        })
        : null;

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-5 sm:space-y-6">
                {checklist && !checklist.allDone && (
                    <SetupChecklist steps={checklist.steps} completedCount={checklist.completedCount} />
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold">Dashboard</h2>
                    <AnalyticsFilters />
                </div>

                <AnalyticsCards
                    current={performance.current}
                    previous={performance.previous}
                    days={period.days}
                    showCosts
                    isStaff
                    links={{ calls: '/calls', analytics: '/analytics', cost: '/billing' }}
                />

                <div className="grid gap-4 md:grid-cols-7">
                    <UsageChart data={callsPerDay} />

                    {clients && clients.length > 0 ? (
                        <ClientResultsCard
                            clients={clients}
                            results={performance.byClient}
                            days={String(period.days ?? 'all')}
                        />
                    ) : (
                        <Card className="md:col-span-3 min-w-0">
                            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                                <div className="flex items-center gap-2">
                                    <CardTitle className="text-base">Agents</CardTitle>
                                    {agents && agents.length > 0 && (
                                        <span className="text-xs text-muted-foreground">{agents.length}</span>
                                    )}
                                </div>
                                {agents && agents.length > 0 && (
                                    <Link href="/agents" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                                        View all &rarr;
                                    </Link>
                                )}
                            </CardHeader>
                            <CardContent className="pt-0">
                                <div className="space-y-1 max-h-[300px] overflow-y-auto">
                                    {agents && agents.length > 0 ? (
                                        agents.map((agent) => (
                                            <Link
                                                key={agent.id}
                                                href={`/agents/${agent.id}`}
                                                className="flex items-center justify-between py-2 px-2 -mx-2 rounded-md text-sm hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:outline-none transition-colors"
                                            >
                                                <span className="font-medium truncate">{agent.name}</span>
                                                <span className="text-[11px] font-medium text-muted-foreground/70 bg-muted px-1.5 py-0.5 rounded shrink-0 ml-2">{agent.provider}</span>
                                            </Link>
                                        ))
                                    ) : (
                                        <p className="text-muted-foreground text-sm py-4">
                                            No agents yet. Add your API keys in <Link href="/settings" className="underline hover:text-foreground">Settings</Link>, then sync.
                                        </p>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    )}
                </div>

                <div>
                    <div className="flex items-center justify-between mb-3">
                        <h3 className="text-lg font-semibold">Recent calls</h3>
                        <Link href="/calls" className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                            View all &rarr;
                        </Link>
                    </div>
                    <CallsTable calls={(recentCalls || []) as (Call & { agents: { name: string; provider: string } })[]} showClient />
                </div>
            </div>
        </div>
    );
}

