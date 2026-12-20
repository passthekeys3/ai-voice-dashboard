import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { safeParseJson, isValidUuid } from '@/lib/validation';
import { kpiUpdateSchema, kpiInputSchema } from '@/lib/kpis/definition';
import { toCustomKpi } from '@/lib/kpis/compute';
import { validateKpiReferences } from '@/lib/kpis/references';

interface RouteParams {
    params: Promise<{ id: string }>;
}

async function authorize() {
    const user = await getCurrentUser();
    if (!user) {
        return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }
    if (!isAgencyAdmin(user)) {
        return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
    const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'custom_kpis', user.agency.beta_ends_at);
    if (tierError) {
        return { error: NextResponse.json({ error: tierError }, { status: 403 }) };
    }
    return { user };
}

// PATCH /api/kpis/[id] - Update a custom KPI
export async function PATCH(request: NextRequest, { params }: RouteParams) {
    try {
        const auth = await authorize();
        if (auth.error) return auth.error;
        const { user } = auth;

        const { id } = await params;
        if (!isValidUuid(id)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;

        const parsed = kpiUpdateSchema.safeParse(bodyOrError);
        if (!parsed.success) {
            return NextResponse.json(
                { error: parsed.error.issues[0]?.message ?? 'Invalid KPI' },
                { status: 400 },
            );
        }
        const update = parsed.data;

        const supabase = await createClient();

        const { data: existingRow, error: findError } = await supabase
            .from('custom_kpis')
            .select('*')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();
        if (findError || !existingRow) {
            return NextResponse.json({ error: 'KPI not found' }, { status: 404 });
        }
        const existing = toCustomKpi(existingRow);

        // Validate the merged result so metric/field/filters can't drift out of sync.
        const merged = kpiInputSchema.safeParse({
            name: update.name ?? existing.name,
            description: update.description === undefined ? existing.description : update.description,
            client_id: update.client_id === undefined ? existing.client_id : update.client_id,
            metric: update.metric ?? existing.metric,
            field: update.field === undefined
                ? (update.metric && update.metric !== existing.metric ? null : existing.field)
                : update.field,
            filters: update.filters ?? existing.filters,
        });
        if (!merged.success) {
            return NextResponse.json(
                { error: merged.error.issues[0]?.message ?? 'Invalid KPI' },
                { status: 400 },
            );
        }
        const next = merged.data;

        const refError = await validateKpiReferences(supabase, user.agency.id, {
            client_id: update.client_id === undefined ? undefined : next.client_id,
            filters: update.filters === undefined ? undefined : next.filters,
        });
        if (refError) {
            return NextResponse.json({ error: refError }, { status: 404 });
        }

        const { data, error } = await supabase
            .from('custom_kpis')
            .update({
                name: next.name,
                description: next.description || null,
                client_id: next.client_id ?? null,
                metric: next.metric,
                field: next.field ?? null,
                filters: next.filters,
            })
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .select('*')
            .single();

        if (error || !data) {
            console.error('KPI update error:', error?.code);
            return NextResponse.json({ error: 'Failed to update KPI' }, { status: 500 });
        }

        return NextResponse.json({ data: toCustomKpi(data) });
    } catch (error) {
        console.error('Error updating KPI:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// DELETE /api/kpis/[id] - Delete a custom KPI
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
    try {
        const auth = await authorize();
        if (auth.error) return auth.error;
        const { user } = auth;

        const { id } = await params;
        if (!isValidUuid(id)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }

        const supabase = await createClient();
        const { data, error } = await supabase
            .from('custom_kpis')
            .delete()
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .select('id');

        if (error) {
            console.error('KPI delete error:', error.code);
            return NextResponse.json({ error: 'Failed to delete KPI' }, { status: 500 });
        }
        if (!data || data.length === 0) {
            return NextResponse.json({ error: 'KPI not found' }, { status: 404 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting KPI:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
