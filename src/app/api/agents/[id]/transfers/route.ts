import { NextRequest, NextResponse } from 'next/server';
import type { VoiceProvider } from '@/types';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { getProviderKey, resolveProviderApiKeys } from '@/lib/providers/resolve-keys';
import { replaceRetellTools } from '@/lib/providers/retell';
import { replaceVapiTools } from '@/lib/providers/vapi';
import { createServiceClient } from '@/lib/supabase/server';
import { isRetellTransferTool, isVapiTransferTool, retellTransferTools, validateTransfers, vapiTransferTools } from '@/lib/transfers';
import { isValidUuid } from '@/lib/validation';

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

// PUT /api/agents/[id]/transfers - Save who this agent can transfer calls to. An empty list turns it off.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const user = await getCurrentUser();
    if (!user) return fail('Unauthorized', 401);
    if (!isAgencyAdmin(user)) return fail('Forbidden', 403);
    const { id } = await params;
    if (!isValidUuid(id)) return fail('Invalid ID format', 400);

    const body = await request.json().catch(() => null);
    const checked = validateTransfers(body?.transfers);
    if ('error' in checked) return fail(checked.error, 400);
    const { transfers } = checked;

    const supabase = createServiceClient();
    const { data: agent } = await supabase
        .from('agents')
        .select('id, client_id, provider, external_id, config')
        .eq('id', id)
        .eq('agency_id', user.agency.id)
        .single();
    if (!agent) return fail('Agent not found', 404);
    if (!['retell', 'vapi'].includes(agent.provider) || !agent.external_id) {
        return fail('Transfers work with Retell and Vapi agents', 400);
    }

    if (transfers.length > 0) {
        const { data: own, error } = await supabase
            .from('phone_numbers')
            .select('phone_number')
            .eq('agency_id', user.agency.id)
            .eq('inbound_agent_id', agent.id)
            .in('phone_number', transfers.map((t) => t.number))
            .limit(1);
        if (error) console.error('[TRANSFERS] number lookup failed:', error.code);
        if (own?.length) return fail(`${own[0].phone_number} is answered by this agent, so the call would come straight back.`, 400);
    }

    const keys = await resolveProviderApiKeys(supabase, user.agency.id, agent.client_id);
    const apiKey = getProviderKey(keys, agent.provider as VoiceProvider);
    if (!apiKey) return fail(`No ${agent.provider} API key configured`, 400);

    try {
        if (agent.provider === 'retell') {
            const ok = await replaceRetellTools(apiKey, agent.external_id, retellTransferTools(transfers), isRetellTransferTool);
            if (!ok) return fail('This agent uses a conversation flow. Add transfers to its steps in Retell.', 400);
        } else {
            await replaceVapiTools(apiKey, agent.external_id, vapiTransferTools(transfers), isVapiTransferTool);
        }
    } catch (err) {
        console.error('[TRANSFERS] provider update failed:', err instanceof Error ? err.message : 'Unknown error');
        return fail(`Couldn't update the agent on ${agent.provider}`, 502);
    }

    const { error: saveError } = await supabase
        .from('agents')
        .update({ config: { ...(agent.config ?? {}), transfers }, updated_at: new Date().toISOString() })
        .eq('id', agent.id)
        .eq('agency_id', user.agency.id);
    if (saveError) {
        console.error('[TRANSFERS] save failed:', saveError.code);
        return fail('The agent was updated, but we could not save your settings. Please save again.', 500);
    }
    return NextResponse.json({ data: { transfers } });
}
