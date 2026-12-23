import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { safeParseJson } from '@/lib/validation';
import { kpiInputSchema } from '@/lib/kpis/definition';
import { MAX_KPIS_PER_AGENCY } from '@/lib/kpis/options';
import { toCustomKpi } from '@/lib/kpis/compute';
import { validateKpiReferences } from '@/lib/kpis/references';

// GET /api/kpis - List the agency's custom KPIs
export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'custom_kpis', user.agency.beta_ends_at);
        if (tierError) {
            return NextResponse.json({ error: tierError }, { status: 403 });
        }

        const supabase = await createClient();
        const { data, error } = await supabase
            .from('custom_kpis')
            .select('*')
            .eq('agency_id', user.agency.id)
            .order('position', { ascending: true })
            .order('created_at', { ascending: true })
            .limit(MAX_KPIS_PER_AGENCY);

        if (error) {
            console.error('KPI list error:', error.code);
            return NextResponse.json({ error: 'Failed to fetch KPIs' }, { status: 500 });
        }

        return NextResponse.json({ data: (data ?? []).map(toCustomKpi) });
    } catch (error) {
        console.error('Error fetching KPIs:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// POST /api/kpis - Create a custom KPI
export async function POST(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'custom_kpis', user.agency.beta_ends_at);
        if (tierError) {
            return NextResponse.json({ error: tierError }, { status: 403 });
        }

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;

        const parsed = kpiInputSchema.safeParse(bodyOrError);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message ?? 'Invalid KPI' },
                { status: 400 },
            );
        }
        const input = parsed.data;

        const supabase = await createClient();

        const refError = await validateKpiReferences(supabase, user.agency.id, input);
        if (refError) {
            return NextResponse.json({ error: refError }, { status: 404 });
        }

        const { count, error: countError } = await supabase
            .from('custom_kpis')
            .select('id', { count: 'exact', head: true })
            .eq('agency_id', user.agency.id);
        if (countError) {
            console.error('KPI count error:', countError.code);
            return NextResponse.json({ error: 'Failed to create KPI' }, { status: 500 });
        }
        if ((count ?? 0) >= MAX_KPIS_PER_AGENCY) {
            return NextResponse.json(
                { error: `You can have up to ${MAX_KPIS_PER_AGENCY} custom KPIs. Delete one to add another.` },
                { status: 400 },
            );
        }

        const { data, error } = await supabase
            .from('custom_kpis')
            .insert({
                agency_id: user.agency.id,
                client_id: input.client_id ?? null,
                name: input.name,
                description: input.description || null,
                metric: input.metric,
                field: input.field ?? null,
                filters: input.filters,
                position: count ?? 0,
            })
            .select('*')
            .single();

        if (error || !data) {
            console.error('KPI create error:', error?.code);
            return NextResponse.json({ error: 'Failed to create KPI' }, { status: 500 });
        }

        return NextResponse.json({ data: toCustomKpi(data) }, { status: 201 });
    } catch (error) {
        console.error('Error creating KPI:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
