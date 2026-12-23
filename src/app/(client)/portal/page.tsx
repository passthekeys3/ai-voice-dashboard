import type { Metadata } from 'next';

import { requireAuth } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { CallsTable } from '@/components/dashboard/CallsTable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { loadDailyCalls, loadPerformance, parsePeriod } from '@/lib/analytics/performance';
import { callForClient } from '@/lib/calls/client-view';
import { getUserPermissions } from '@/lib/permissions';
import type { Call } from '@/types';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

interface Props {
    searchParams: Promise<{ days?: string }>;
}

export default async function ClientDashboardPage({ searchParams }: Props) {
    const user = await requireAuth();
    const permissions = getUserPermissions(user);

    const clientId = user.client?.id;

    // Client users must have a client_id to see any data
    if (!clientId) {
        return (
            <div className="flex flex-col h-full">
                <Header
                    userName={user.profile.full_name}
                    userEmail={user.email}
                    userAvatar={user.profile.avatar_url}
                />
                <div className="flex-1 p-4 sm:p-6 flex items-center justify-center">
                    <div className="text-center">
                        <h1 className="text-xl font-semibold">No client account linked</h1>
                        <p className="text-muted-foreground mt-2">
                            Please contact your agency administrator to set up your account.
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    const now = new Date();
    const period = parsePeriod((await searchParams).days, now);
    const timeZone = user.agency.calling_window?.timezone_override || 'America/New_York';

    // The service role skips row-level security: everything below is limited to this client
    const supabase = createServiceClient();
    const { data: agents } = await supabase
        .from('agents')
        .select('id, name')
        .eq('agency_id', user.agency.id)
        .eq('client_id', clientId);
    const agentIds = agents?.map(a => a.id) || [];

    const [{ data: recentCalls }, { current, previous }, callsPerDay] = await Promise.all([
        supabase
            .from('calls')
            .select('*, agents(name, provider)')
            .eq('client_id', clientId)
            .in('agent_id', agentIds)
            .order('started_at', { ascending: false })
            .limit(5),
        loadPerformance(supabase, { agentIds, clientId, period }),
        loadDailyCalls(supabase, { agentIds, clientId, period, timeZone, now }),
    ]);

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-6 sm:space-y-8">
                <div className="flex animate-fade-up flex-wrap items-end justify-between gap-3">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">
                            Welcome back, {user.profile.full_name?.split(' ')[0] || 'there'}
                        </h1>
                        <p className="text-muted-foreground mt-1">
                            Here&apos;s an overview of your voice AI performance
                        </p>
                    </div>
                    <AnalyticsFilters />
                </div>

                <AnalyticsCards
                    current={current}
                    previous={previous}
                    days={period.days}
                    showCosts={permissions.show_costs}
                    links={{
                        calls: '/portal/calls',
                        analytics: permissions.show_analytics ? '/portal/analytics' : undefined,
                        cost: '/portal/billing',
                    }}
                />

                <div className="grid gap-4 md:grid-cols-7">
                    <UsageChart data={callsPerDay} />

                    <Card className="md:col-span-3 min-w-0">
                        <CardHeader>
                            <CardTitle>Your Agents</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="space-y-4">
                                {agents && agents.length > 0 ? (
                                    agents.map((agent) => (
                                        <div key={agent.id} className="flex items-center justify-between">
                                            <span className="font-medium truncate">{agent.name}</span>
                                        </div>
                                    ))
                                ) : (
                                    <p className="text-muted-foreground text-sm">
                                        No agents assigned yet. Contact your agency administrator.
                                    </p>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <Card>
                    <CardHeader>
                        <CardTitle>Recent Calls</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <CallsTable
                            calls={(recentCalls || []).map((c) => callForClient(c, permissions)) as (Call & { agents: { name: string; provider: string } })[]}
                            showCosts={permissions.show_costs}
                            showTranscripts={permissions.show_transcripts}
                            allowPlayback={permissions.allow_playback}
                            basePath="/portal/calls"
                        />
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
