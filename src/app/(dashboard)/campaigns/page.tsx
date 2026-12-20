import type { Metadata } from 'next';
import Link from 'next/link';

import { requireAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { TierGate } from '@/components/ui/tier-gate';
import { getTierFromPriceId } from '@/lib/billing/tiers';
import { NewCampaignDialog } from '@/components/dashboard/NewCampaignDialog';
import { CampaignStatusBadge } from '@/components/dashboard/CampaignStatusBadge';
import { Card, CardContent } from '@/components/ui/card';
import { ShieldBan } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { campaignDisplayStatus } from '@/lib/campaigns/contacts';
import { loadCampaignCounts } from '@/lib/campaigns/server';

export const metadata: Metadata = { title: 'Campaigns' };

export default async function CampaignsPage() {
    const user = await requireAgencyAdmin();
    const supabase = await createClient();
    const tierInfo = getTierFromPriceId(user.agency.subscription_price_id || '');
    const currentTier = tierInfo?.tier ?? null;

    const [{ data: campaigns }, { data: agents }, { data: phoneNumbers }] = await Promise.all([
        supabase
            .from('call_campaigns')
            .select('*, agent:agents(name)')
            .eq('agency_id', user.agency.id)
            .order('created_at', { ascending: false })
            .limit(100),
        supabase.from('agents').select('id, name, provider').eq('agency_id', user.agency.id).order('name'),
        supabase
            .from('phone_numbers')
            .select('id, phone_number, nickname')
            .eq('agency_id', user.agency.id)
            .eq('status', 'active')
            .order('phone_number'),
    ]);

    const counts = await loadCampaignCounts(supabase, (campaigns ?? []).map((c) => c.id));

    return (
        <div className="flex flex-col h-full">
            <Header
                title="Campaigns"
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />
            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 overflow-auto">
                <div className="flex justify-end">
                    <Link
                        href="/do-not-call"
                        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                    >
                        <ShieldBan className="h-4 w-4" aria-hidden="true" />
                        Do-not-call list
                    </Link>
                </div>
                <TierGate currentTier={currentTier} requiredFeature="outbound_campaigns" label="Outbound Campaigns">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-lg font-semibold">Outbound campaigns</h2>
                            <p className="text-sm text-muted-foreground">Call a whole contact list with one agent, paced and inside your calling window.</p>
                        </div>
                        <NewCampaignDialog agents={agents ?? []} phoneNumbers={phoneNumbers ?? []} />
                    </div>

                    {(campaigns ?? []).length === 0 ? (
                        <Card>
                            <CardContent className="py-10 text-center text-sm text-muted-foreground">
                                No campaigns yet. Upload a CSV of contacts to start one.
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="grid gap-3">
                            {(campaigns ?? []).map((c) => {
                                const cc = counts[c.id];
                                const done = cc.completed + cc.failed;
                                const total = c.total_contacts || done + cc.pending + cc.paused + cc.in_progress + cc.cancelled;
                                return (
                                    <Link key={c.id} href={`/campaigns/${c.id}`}>
                                        <Card className="hover:bg-muted/40 transition-colors">
                                            <CardContent className="py-4 space-y-2">
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <p className="font-medium truncate">{c.name}</p>
                                                        <p className="text-xs text-muted-foreground">{c.agent?.name ?? 'Agent'} · {total} contacts</p>
                                                    </div>
                                                    <CampaignStatusBadge status={campaignDisplayStatus(c.status, cc, c.starts_at)} />
                                                </div>
                                                <Progress value={total ? (done / total) * 100 : 0} />
                                                <p className="text-xs text-muted-foreground">
                                                    {cc.completed} dialed · {cc.failed} failed · {cc.pending + cc.paused + cc.in_progress} left
                                                    {cc.cancelled ? ` · ${cc.cancelled} cancelled` : ''}
                                                </p>
                                            </CardContent>
                                        </Card>
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </TierGate>
            </div>
        </div>
    );
}
