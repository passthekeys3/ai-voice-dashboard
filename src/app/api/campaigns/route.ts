import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { safeParseJson } from '@/lib/validation';
import { campaignDisplayStatus } from '@/lib/campaigns/contacts';
import { createCampaign } from '@/lib/campaigns/create';
import { loadCampaignCounts } from '@/lib/campaigns/server';
import { ServiceError } from '@/lib/service-error';

// GET /api/campaigns - List the agency's campaigns with progress counts
export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'outbound_campaigns', user.agency.beta_ends_at);
        if (tierError) return NextResponse.json({ error: tierError }, { status: 403 });

        const supabase = await createClient();
        const { data: campaigns, error } = await supabase
            .from('call_campaigns')
            .select('*, agent:agents(name)')
            .eq('agency_id', user.agency.id)
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) {
            console.error('Campaign list error:', error.code);
            return NextResponse.json({ error: 'Failed to fetch campaigns' }, { status: 500 });
        }

        const counts = await loadCampaignCounts(supabase, (campaigns ?? []).map((c) => c.id));
        return NextResponse.json({
            data: (campaigns ?? []).map((c) => ({
                ...c,
                counts: counts[c.id],
                display_status: campaignDisplayStatus(c.status, counts[c.id], c.starts_at),
            })),
        });
    } catch (error) {
        console.error('Error listing campaigns:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// POST /api/campaigns - Create a campaign and schedule one call per contact
export async function POST(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'outbound_campaigns', user.agency.beta_ends_at);
        if (tierError) return NextResponse.json({ error: tierError }, { status: 403 });

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const body = bodyOrError as Record<string, unknown>;

        const { campaign, summary } = await createCampaign(await createClient(), user, body);
        return NextResponse.json({ data: campaign, summary }, { status: 201 });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error creating campaign:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
