import type { SupabaseClient } from '@supabase/supabase-js';
import { emptyCounts, type CampaignCounts } from '@/lib/campaigns/contacts';

/** Per-status call counts for campaigns (RPC is SECURITY INVOKER, so RLS applies). */
export async function loadCampaignCounts(
    supabase: SupabaseClient,
    ids: string[],
): Promise<Record<string, CampaignCounts>> {
    const counts: Record<string, CampaignCounts> = {};
    ids.forEach((id) => { counts[id] = emptyCounts(); });
    if (ids.length === 0) return counts;
    const { data } = await supabase.rpc('campaign_call_counts', { p_campaign_ids: ids });
    for (const row of (data ?? []) as { campaign_id: string; status: string; n: number | string }[]) {
        const c = counts[row.campaign_id];
        if (c && row.status in c) c[row.status as keyof CampaignCounts] = Number(row.n);
    }
    return counts;
}
