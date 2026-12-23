import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { isValidUuid, safeParseJson } from '@/lib/validation';
import { planCallTimes } from '@/lib/campaigns/contacts';

type RouteContext = { params: Promise<{ id: string }> };

async function authorize() {
    const user = await getCurrentUser();
    if (!user) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    if (!isAgencyAdmin(user)) return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'outbound_campaigns', user.agency.beta_ends_at);
    if (tierError) return { response: NextResponse.json({ error: tierError }, { status: 403 }) };
    return { user };
}

// GET /api/campaigns/[id] - Campaign with its calls
export async function GET(_request: NextRequest, { params }: RouteContext) {
    try {
        const auth = await authorize();
        if (auth.response) return auth.response;
        const { user } = auth;

        const { id } = await params;
        if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid campaign id' }, { status: 400 });

        const supabase = await createClient();
        const { data: campaign } = await supabase
            .from('call_campaigns')
            .select('*, agent:agents(name)')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();
        if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

        const { data: calls } = await supabase
            .from('scheduled_calls')
            .select('id, to_number, contact_name, scheduled_at, status, error_message, external_call_id, completed_at')
            .eq('campaign_id', id)
            .eq('agency_id', user.agency.id)
            .order('scheduled_at', { ascending: true })
            .limit(1000);

        return NextResponse.json({ data: { ...campaign, calls: calls ?? [] } });
    } catch (error) {
        console.error('Error fetching campaign:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// PATCH /api/campaigns/[id] - { action: 'pause' | 'resume' | 'cancel' }
export async function PATCH(request: NextRequest, { params }: RouteContext) {
    try {
        const auth = await authorize();
        if (auth.response) return auth.response;
        const { user } = auth;

        const { id } = await params;
        if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid campaign id' }, { status: 400 });

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const action = (bodyOrError as Record<string, unknown>).action;
        if (action !== 'pause' && action !== 'resume' && action !== 'cancel') {
            return NextResponse.json({ error: 'Action must be pause, resume or cancel' }, { status: 400 });
        }

        const supabase = await createClient();
        const { data: campaign } = await supabase
            .from('call_campaigns')
            .select('id, status, calls_per_batch')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();
        if (!campaign) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
        if (campaign.status === 'cancelled') {
            return NextResponse.json({ error: 'This campaign was cancelled' }, { status: 409 });
        }

        const nowIso = new Date().toISOString();

        if (action === 'pause') {
            if (campaign.status === 'paused') return NextResponse.json({ data: { status: 'paused', changed: 0 } });
            const { data: moved, error } = await supabase
                .from('scheduled_calls')
                .update({ status: 'paused', updated_at: nowIso })
                .eq('campaign_id', id)
                .eq('agency_id', user.agency.id)
                .eq('status', 'pending')
                .select('id');
            if (error) return NextResponse.json({ error: 'Failed to pause campaign' }, { status: 500 });
            await supabase.from('call_campaigns').update({ status: 'paused', updated_at: nowIso }).eq('id', id);
            return NextResponse.json({ data: { status: 'paused', changed: moved?.length ?? 0 } });
        }

        if (action === 'cancel') {
            const { data: moved, error } = await supabase
                .from('scheduled_calls')
                .update({ status: 'cancelled', updated_at: nowIso })
                .eq('campaign_id', id)
                .eq('agency_id', user.agency.id)
                .in('status', ['pending', 'paused'])
                .select('id');
            if (error) return NextResponse.json({ error: 'Failed to cancel campaign' }, { status: 500 });
            await supabase.from('call_campaigns').update({ status: 'cancelled', updated_at: nowIso }).eq('id', id);
            return NextResponse.json({ data: { status: 'cancelled', changed: moved?.length ?? 0 } });
        }

        // resume: re-stagger paused calls from now, in their original order
        if (campaign.status !== 'paused') return NextResponse.json({ data: { status: campaign.status, changed: 0 } });
        const { data: paused, error: pausedError } = await supabase
            .from('scheduled_calls')
            .select('id, lead_timezone')
            .eq('campaign_id', id)
            .eq('agency_id', user.agency.id)
            .eq('status', 'paused')
            .order('scheduled_at', { ascending: true })
            .limit(1000);
        if (pausedError) return NextResponse.json({ error: 'Failed to resume campaign' }, { status: 500 });

        const times = planCallTimes(
            (paused ?? []).map((row) => row.lead_timezone),
            new Date(),
            campaign.calls_per_batch,
            user.agency.calling_window,
        );
        // Group by batch time so each batch is one update
        const byTime = new Map<string, string[]>();
        (paused ?? []).forEach((row, i) => {
            const key = times[i].toISOString();
            byTime.set(key, [...(byTime.get(key) ?? []), row.id]);
        });
        for (const [scheduledAt, ids] of byTime) {
            const { error } = await supabase
                .from('scheduled_calls')
                .update({ status: 'pending', scheduled_at: scheduledAt, updated_at: nowIso })
                .in('id', ids)
                .eq('status', 'paused');
            if (error) return NextResponse.json({ error: 'Failed to resume campaign' }, { status: 500 });
        }
        await supabase.from('call_campaigns').update({ status: 'active', updated_at: nowIso }).eq('id', id);
        return NextResponse.json({ data: { status: 'active', changed: paused?.length ?? 0 } });
    } catch (error) {
        console.error('Error updating campaign:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
