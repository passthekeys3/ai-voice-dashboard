import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { requireAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validation';
import { Header } from '@/components/dashboard/Header';
import { TierGate } from '@/components/ui/tier-gate';
import { getTierFromPriceId } from '@/lib/billing/tiers';
import { CampaignActions } from '@/components/dashboard/CampaignActions';
import { CampaignStatusBadge } from '@/components/dashboard/CampaignStatusBadge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ArrowLeft } from 'lucide-react';
import { campaignDisplayStatus, emptyCounts, type CampaignCounts } from '@/lib/campaigns/contacts';
import { LocalTime } from '@/components/ui/local-time';

export const metadata: Metadata = { title: 'Campaign' };

const CALL_STATUS: Record<string, { label: string; variant: 'secondary' | 'outline' | 'destructive' | 'success' | 'info' }> = {
    pending: { label: 'Queued', variant: 'outline' },
    paused: { label: 'Paused', variant: 'secondary' },
    in_progress: { label: 'Dialing', variant: 'info' },
    completed: { label: 'Dialed', variant: 'success' },
    failed: { label: 'Failed', variant: 'destructive' },
    cancelled: { label: 'Cancelled', variant: 'secondary' },
};

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const user = await requireAgencyAdmin();
    const { id } = await params;
    if (!isValidUuid(id)) notFound();

    const supabase = await createClient();
    const tierInfo = getTierFromPriceId(user.agency.subscription_price_id || '');

    const { data: campaign } = await supabase
        .from('call_campaigns')
        .select('*, agent:agents(name)')
        .eq('id', id)
        .eq('agency_id', user.agency.id)
        .single();
    if (!campaign) notFound();

    const { data: calls } = await supabase
        .from('scheduled_calls')
        .select('id, to_number, contact_name, scheduled_at, status, error_message, external_call_id')
        .eq('campaign_id', id)
        .eq('agency_id', user.agency.id)
        .order('scheduled_at', { ascending: true })
        .limit(1000);

    const counts: CampaignCounts = emptyCounts();
    for (const c of calls ?? []) {
        if (c.status in counts) counts[c.status as keyof CampaignCounts]++;
    }
    const total = (calls ?? []).length;
    const done = counts.completed + counts.failed;
    const open = counts.pending + counts.paused + counts.in_progress;
    const display = campaignDisplayStatus(campaign.status, counts, campaign.starts_at);

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Campaign"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />
            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <TierGate currentTier={tierInfo?.tier ?? null} requiredFeature="outbound_campaigns" label="Outbound Campaigns">
                    <Link href="/campaigns" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
                        <ArrowLeft className="mr-1 h-4 w-4" /> All campaigns
                    </Link>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-lg font-semibold">{campaign.name}</h2>
                                <CampaignStatusBadge status={display} />
                            </div>
                            <p className="text-sm text-muted-foreground">
                                {campaign.agent?.name ?? 'Agent'} · {campaign.calls_per_batch} calls every 5 minutes · started <LocalTime iso={campaign.starts_at} />
                            </p>
                        </div>
                        <CampaignActions campaignId={campaign.id} status={campaign.status} hasOpenCalls={open > 0} />
                    </div>

                    <Card>
                        <CardHeader><CardTitle className="text-base">Progress</CardTitle></CardHeader>
                        <CardContent className="space-y-3">
                            <Progress value={total ? (done / total) * 100 : 0} />
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                                <div><p className="text-muted-foreground">Dialed</p><p className="text-xl font-semibold">{counts.completed}</p></div>
                                <div><p className="text-muted-foreground">Failed</p><p className="text-xl font-semibold">{counts.failed}</p></div>
                                <div><p className="text-muted-foreground">Left</p><p className="text-xl font-semibold">{open}</p></div>
                                <div><p className="text-muted-foreground">Cancelled</p><p className="text-xl font-semibold">{counts.cancelled}</p></div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader><CardTitle className="text-base">Contacts</CardTitle></CardHeader>
                        <CardContent className="overflow-x-auto">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Contact</TableHead>
                                        <TableHead>Number</TableHead>
                                        <TableHead>Planned</TableHead>
                                        <TableHead>Status</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {(calls ?? []).map((call) => {
                                        const s = CALL_STATUS[call.status] ?? { label: call.status, variant: 'outline' as const };
                                        return (
                                            <TableRow key={call.id}>
                                                <TableCell>{call.contact_name || '—'}</TableCell>
                                                <TableCell className="font-mono text-xs">{call.to_number}</TableCell>
                                                <TableCell className="text-xs"><LocalTime iso={call.scheduled_at} /></TableCell>
                                                <TableCell>
                                                    <Badge variant={s.variant}>{s.label}</Badge>
                                                    {call.status === 'failed' && call.error_message && (
                                                        <p className="mt-1 text-xs text-muted-foreground max-w-xs">{call.error_message}</p>
                                                    )}
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </CardContent>
                    </Card>
                </TierGate>
            </div>
        </div>
    );
}
