import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { AgencyIntegrations } from '@/types';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { withErrorHandling } from '@/lib/api/response';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { createServiceClient } from '@/lib/supabase/server';
import { createCrmKey } from '@/lib/triggers/crm-key';

const schema = z.object({
    provider: z.enum(['ghl', 'hubspot']),
    enabled: z.boolean().optional(),
    default_agent_id: z.uuid().optional(),
    new_key: z.literal(true).optional(),
});

// PATCH /api/integrations/call-trigger - Let CRM workflows start calls. A new key is returned only once.
export const PATCH = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user || !isAgencyAdmin(user)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { agency } = user;
    const tierError = checkFeatureAccess(agency.subscription_price_id, agency.subscription_status, 'crm_integrations', agency.beta_ends_at);
    if (tierError) return NextResponse.json({ error: tierError }, { status: 403 });

    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid settings' }, { status: 400 });
    const { provider, enabled, default_agent_id, new_key } = parsed.data;

    const supabase = createServiceClient();
    if (default_agent_id) {
        const { data: agent } = await supabase
            .from('agents').select('id, provider').eq('id', default_agent_id).eq('agency_id', agency.id).maybeSingle();
        if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
        if (agent.provider === 'elevenlabs') return NextResponse.json({ error: "ElevenLabs agents can't make outbound calls." }, { status: 400 });
    }

    const { data: current, error } = await supabase.from('agencies').select('integrations').eq('id', agency.id).single();
    if (error) {
        console.error('Call trigger settings load error:', error.code);
        return NextResponse.json({ error: 'Failed to load settings' }, { status: 500 });
    }
    const integrations = (current.integrations ?? {}) as AgencyIntegrations;
    const before = integrations[provider]?.trigger_config;
    const created = new_key || (enabled && !before?.key_hash) ? createCrmKey(agency.id) : null;
    const config = {
        ...before,
        enabled: enabled ?? before?.enabled ?? false,
        ...(default_agent_id && { default_agent_id }),
        ...(created && { key_hash: created.key_hash, key_hint: created.key_hint }),
    };
    if (config.enabled && !config.default_agent_id) return NextResponse.json({ error: 'Choose the agent that calls first.' }, { status: 400 });

    const { error: saveError } = await supabase
        .from('agencies')
        .update({ integrations: { ...integrations, [provider]: { ...integrations[provider], trigger_config: config } }, updated_at: new Date().toISOString() })
        .eq('id', agency.id);
    if (saveError) {
        console.error('Call trigger settings save error:', saveError.code);
        return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
    }
    return NextResponse.json({
        enabled: config.enabled, default_agent_id: config.default_agent_id, key_hint: config.key_hint, ...(created && { key: created.key }),
    });
});
