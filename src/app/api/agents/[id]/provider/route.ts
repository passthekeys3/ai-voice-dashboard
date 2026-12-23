import { NextRequest, NextResponse } from 'next/server';
import { createClient, createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { canEditAgent, clientAgentChanges } from '@/lib/agents/client-access';
import { readProviderSettings, updateProviderSettings } from '@/lib/agents/provider-settings';
import { ServiceError } from '@/lib/service-error';
import { isValidUuid } from '@/lib/validation';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { id } = await params;
        if (!isValidUuid(id)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }
        // Client logins can't read the provider keys or change agents themselves
        const supabase = isAgencyAdmin(user) ? await createClient() : createServiceClient();

        // Get the agent
        const { data: agent, error: agentError } = await supabase
            .from('agents')
            .select('external_id, provider, config, client_id')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();

        if (agentError || !agent) {
            return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
        }

        if (!canEditAgent(user, agent)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        return NextResponse.json({ data: await readProviderSettings(supabase, user.agency.id, agent) });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error fetching agent provider data:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { id } = await params;
        if (!isValidUuid(id)) {
            return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });
        }
        const body = await request.json();

        if (isAgencyAdmin(user)) {
            await updateProviderSettings(await createClient(), user.agency.id, id, body);
            return NextResponse.json({ success: true });
        }

        const supabase = createServiceClient();
        const { data: agent } = await supabase
            .from('agents')
            .select('client_id')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();

        if (!agent || !canEditAgent(user, agent)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const changes = clientAgentChanges.safeParse(body);
        if (!changes.success) {
            return NextResponse.json({ error: changes.error.issues[0].message }, { status: 400 });
        }
        await updateProviderSettings(supabase, user.agency.id, id, changes.data);

        return NextResponse.json({ success: true });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error updating agent on provider:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
