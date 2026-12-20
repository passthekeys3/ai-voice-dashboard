import type { Metadata } from 'next';

import { requireAuth } from '@/lib/auth';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { AnalyticsFilters } from '@/components/dashboard/AnalyticsFilters';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { KpiCards } from '@/components/dashboard/KpiCards';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getUserPermissions } from '@/lib/permissions';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { loadKpisForView } from '@/lib/kpis/load';
import { redirect } from 'next/navigation';
import type { AnalyticsOverview } from '@/types';

interface Props {
    searchParams: Promise<{ days?: string }>;
}

export const metadata: Metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

export default async function ClientAnalyticsPage({ searchParams }: Props) {
    const user = await requireAuth();
    const permissions = getUserPermissions(user);

    // Redirect if client user doesn't have analytics permission
    if (!permissions.show_analytics) {
        redirect('/portal');
    }

    const clientId = user.client?.id;

    const params = await searchParams;
    const daysParam = params.days || '30';
    const days = daysParam === 'all' ? null : (parseInt(daysParam) || 30);

    const supabase = await createClient();

    const endDate = new Date();
    const startDate = days ? new Date() : null;
    if (startDate && days) {
        startDate.setDate(startDate.getDate() - days);
    }

    // Scope agents to client to prevent leaking other clients' agent names
    let agentsQuery = supabase
        .from('agents')
        .select('id, name')
        .eq('agency_id', user.agency.id);

    if (clientId) {
        agentsQuery = agentsQuery.eq('client_id', clientId);
    }

    const { data: agents } = await agentsQuery;

    const agentIds = agents?.map(a => a.id) || [];

    let analytics: AnalyticsOverview = {
        total_calls: 0,
        total_minutes: 0,
        total_cost: 0,
        success_rate: 0,
        avg_call_duration: 0,
        calls_by_day: [],
        calls_by_agent: [],
    };

    if (agentIds.length > 0) {
        let callsQuery = supabase
            .from('calls')
            .select('id, duration_seconds, cost_cents, status, started_at, agent_id')
            .in('agent_id', agentIds);

        if (startDate) {
            callsQuery = callsQuery.gte('started_at', startDate.toISOString());
        }
        callsQuery = callsQuery.lte('started_at', endDate.toISOString());

        if (clientId) {
            callsQuery = callsQuery.eq('client_id', clientId);
        }

        const { data: calls } = await callsQuery;

        if (calls && calls.length > 0) {
            const totalCalls = calls.length;
            const completedCalls = calls.filter(c => c.status === 'completed').length;
            const totalMinutes = calls.reduce((acc, c) => acc + (c.duration_seconds || 0), 0) / 60;
            const totalCost = calls.reduce((acc, c) => acc + (c.cost_cents || 0), 0) / 100;
            const successRate = totalCalls > 0 ? (completedCalls / totalCalls) * 100 : 0;
            const avgCallDuration = totalCalls > 0 ? totalMinutes / totalCalls : 0;

            const toDateStr = (d: Date) => d.toISOString().split('T')[0];
            const callsByDay: Record<string, number> = {};
            calls.forEach(call => {
                const date = toDateStr(new Date(call.started_at));
                callsByDay[date] = (callsByDay[date] || 0) + 1;
            });

            let chartStartDate: Date;
            if (days) {
                chartStartDate = new Date();
                chartStartDate.setDate(chartStartDate.getDate() - days);
            } else {
                const earliest = calls.reduce((min, c) => {
                    const d = new Date(c.started_at);
                    return d < min ? d : min;
                }, new Date());
                chartStartDate = earliest;
            }

            const callsByDayArray: { date: string; count: number }[] = [];
            for (let d = new Date(chartStartDate); d <= endDate; d.setDate(d.getDate() + 1)) {
                const dateStr = toDateStr(d);
                callsByDayArray.push({ date: dateStr, count: callsByDay[dateStr] || 0 });
            }

            const callsByAgent: Record<string, number> = {};
            calls.forEach(call => {
                if (call.agent_id) {
                    callsByAgent[call.agent_id] = (callsByAgent[call.agent_id] || 0) + 1;
                }
            });

            const callsByAgentArray = Object.keys(callsByAgent).map(id => ({
                agent_id: id,
                agent_name: agents?.find(a => a.id === id)?.name || 'Unknown',
                count: callsByAgent[id],
            })).sort((a, b) => b.count - a.count);

            analytics = {
                total_calls: totalCalls,
                total_minutes: Math.round(totalMinutes * 100) / 100,
                total_cost: Math.round(totalCost * 100) / 100,
                success_rate: Math.round(successRate * 100) / 100,
                avg_call_duration: Math.round(avgCallDuration * 100) / 100,
                calls_by_day: callsByDayArray,
                calls_by_agent: callsByAgentArray,
            };
        }
    }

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
        supabase: createServiceClient(),
        agencyId: user.agency.id,
        featureEnabled: kpiEnabled && Boolean(clientId),
        clientId,
        agentIds,
        days,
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
                <div className="flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Analytics</h2>
                    <AnalyticsFilters />
                </div>

                <AnalyticsCards
                    totalCalls={analytics.total_calls}
                    totalMinutes={analytics.total_minutes}
                    totalCost={analytics.total_cost}
                    successRate={analytics.success_rate}
                    showCosts={permissions.show_costs}
                />

                {kpiResults.length > 0 && (
                    <div className="space-y-2">
                        <h3 className="text-sm font-semibold">Key metrics</h3>
                        <KpiCards
                            results={kpiResults}
                            truncated={kpisTruncated}
                            comparisonLabel={days ? `vs previous ${days} days` : undefined}
                        />
                    </div>
                )}

                <div className="grid gap-4 md:grid-cols-7">
                    <UsageChart data={analytics.calls_by_day} />

                    <Card className="md:col-span-3 min-w-0">
                        <CardHeader>
                            <CardTitle>Calls by Agent</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="space-y-4">
                                {analytics.calls_by_agent.length > 0 ? (
                                    analytics.calls_by_agent.map((agent) => {
                                        const percentage = analytics.total_calls > 0
                                            ? (agent.count / analytics.total_calls) * 100
                                            : 0;

                                        return (
                                            <div key={agent.agent_id} className="space-y-2">
                                                <div className="flex items-center justify-between text-sm">
                                                    <span className="font-medium truncate">{agent.agent_name}</span>
                                                    <span className="text-muted-foreground">{agent.count} calls</span>
                                                </div>
                                                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                                                    <div
                                                        className="h-2 rounded-full bg-blue-500"
                                                        style={{ width: `${percentage}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })
                                ) : (
                                    <p className="text-muted-foreground text-sm">No agent data available</p>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                    <Card>
                        <CardHeader>
                            <CardTitle>Average Call Duration</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <div className="text-4xl font-bold">
                                {analytics.avg_call_duration.toFixed(1)} min
                            </div>
                            <p className="text-sm text-muted-foreground mt-1">
                                Average duration across all completed calls
                            </p>
                        </CardContent>
                    </Card>

                    {permissions.show_costs && (
                        <Card>
                            <CardHeader>
                                <CardTitle>Cost per Call</CardTitle>
                            </CardHeader>
                            <CardContent>
                                <div className="text-4xl font-bold">
                                    ${analytics.total_calls > 0
                                        ? (analytics.total_cost / analytics.total_calls).toFixed(2)
                                        : '0.00'}
                                </div>
                                <p className="text-sm text-muted-foreground mt-1">
                                    Average cost per call
                                </p>
                            </CardContent>
                        </Card>
                    )}
                </div>
            </div>
        </div>
    );
}
