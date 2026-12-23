import type { Metadata } from 'next';

import { requireAuth } from '@/lib/auth';
import { loadPerformance } from '@/lib/analytics/performance';
import { createCallsReader } from '@/lib/calls/client-view';
import { Header } from '@/components/dashboard/Header';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { getUserPermissions } from '@/lib/permissions';
import { redirect } from 'next/navigation';
import { formatDuration } from '@/lib/utils';

export const metadata: Metadata = { title: 'Billing' };

export default async function ClientBillingPage() {
    const user = await requireAuth();
    const permissions = getUserPermissions(user);

    // Redirect if client user doesn't have costs permission
    const clientId = user.client?.id;
    if (!permissions.show_costs || !clientId) {
        redirect('/portal');
    }

    const supabase = await createCallsReader(user);

    // Get current month stats
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    // Get agents scoped to client
    const { data: agents } = await supabase
        .from('agents')
        .select('id')
        .eq('agency_id', user.agency.id)
        .eq('client_id', clientId);
    const agentIds = agents?.map(a => a.id) || [];

    const { current } = await loadPerformance(supabase, {
        agentIds,
        clientId,
        period: { days: null, since: startOfMonth, previousSince: null },
    });
    const totalCalls = current.calls;
    const totalDuration = formatDuration(current.seconds);
    const totalCost = current.costCents / 100;

    const monthName = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Billing"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto overflow-x-hidden">
                <h1 className="text-lg font-semibold">Billing</h1>

                {/* Current Period Usage */}
                <Card>
                    <CardHeader>
                        <CardTitle>Current Period</CardTitle>
                        <CardDescription>{monthName}</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <div className="grid gap-4 md:grid-cols-3">
                            <div className="space-y-1">
                                <p className="text-sm text-muted-foreground">Total Calls</p>
                                <p className="text-3xl font-bold">{totalCalls}</p>
                            </div>
                            <div className="space-y-1">
                                <p className="text-sm text-muted-foreground">Total Duration</p>
                                <p className="text-3xl font-bold">{totalDuration}</p>
                            </div>
                            <div className="space-y-1">
                                <p className="text-sm text-muted-foreground">Cost (Provider)</p>
                                <p className="text-3xl font-bold">${totalCost.toFixed(2)}</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

                {/* Payment method management is available in the agency dashboard */}
            </div>
        </div>
    );
}
