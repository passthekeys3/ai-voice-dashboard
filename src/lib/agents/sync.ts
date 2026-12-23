/** Shared by the Sync button and the nightly sync. */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AgentConfig, VoiceProvider } from '@/types';
import { PROVIDER_KEY_MAP } from '@/lib/constants/config';
import { getProviderClient } from '@/lib/providers';
import { getProviderKey, resolveProviderApiKeys } from '@/lib/providers/resolve-keys';

/** Settings only we store. The provider doesn't know them, so a sync must not drop them. */
const OUR_SETTINGS = ['live_booking', 'transfers', 'knowledge_base_id', 'bland_kb_ids'] as const;

/** An agent's config after a sync: the provider's current settings plus our own. */
export function syncedConfig(fromProvider: object, saved: Record<string, unknown> | null | undefined): Record<string, unknown> {
    const ours = Object.fromEntries(OUR_SETTINGS.filter((key) => saved?.[key] !== undefined).map((key) => [key, saved![key]]));
    return { ...fromProvider, ...ours };
}

/** Rows that would be lost or broken with the agent */
const DEPENDENTS = [
    'calls', 'workflows', 'call_campaigns', 'scheduled_calls', 'experiments', 'test_suites', 'test_runs', 'api_trigger_log',
] as const;

/** One sync looks up at most this many missing agents per provider */
const MAX_CHECKS = 25;

export interface RemovedAgents {
    /** Taken off the dashboard */
    removed: string[];
    /** Newly marked as deleted at the provider, and kept because of their history */
    kept: string[];
}

/**
 * Deal with agents that were deleted at the provider.
 *
 * Deleting an agent here also deletes its calls, so one with any history is only marked. An agent
 * counts as deleted when no workspace listed it and the provider answers "not found" for it. A
 * wrong key gives a different answer, and those agents are left alone.
 *
 * @param listed  Every agent ID the agency's workspaces returned for this provider. Only call this
 *                when all of them answered.
 */
export async function handleDeletedAgents(
    supabase: SupabaseClient,
    agencyId: string,
    provider: VoiceProvider,
    listed: Set<string>,
): Promise<RemovedAgents> {
    const result: RemovedAgents = { removed: [], kept: [] };
    const { data, error } = await supabase
        .from('agents')
        .select('id, name, external_id, client_id, config, webhook_url, widget_enabled')
        .eq('agency_id', agencyId)
        .eq('provider', provider);
    if (error) throw new Error(`Could not load agents (${error.code})`);

    const missing = (data ?? [])
        .filter((agent) => !listed.has(agent.external_id) && agent.config?.key_source !== 'platform')
        .slice(0, MAX_CHECKS);

    for (const agent of missing) {
        const config = (agent.config ?? {}) as AgentConfig;
        const keys = await resolveProviderApiKeys(supabase, agencyId, agent.client_id);
        const key = getProviderKey(keys, provider);
        if (!key) continue;
        try {
            await getProviderClient(provider, key).getAgent(agent.external_id);
            continue; // Still there, just not in the list
        } catch (err) {
            if (!(err instanceof Error) || !/error: 404$/.test(err.message)) continue;
        }

        // A client's own workspace decides its client. Any other assignment was made by hand.
        const assignedByHand = !!agent.client_id && keys.source[provider] !== 'client';
        const hasSettings = assignedByHand || agent.webhook_url || agent.widget_enabled || OUR_SETTINGS.some((name) => config[name as keyof AgentConfig]);
        if (!hasSettings && !(await hasHistory(supabase, agent.id))) {
            const { error: deleteError } = await supabase.from('agents').delete().eq('id', agent.id).eq('agency_id', agencyId);
            if (deleteError) console.error('[SYNC] Could not remove a deleted agent:', deleteError.code);
            else result.removed.push(agent.name);
        } else {
            if (config.deleted_at_provider) continue; // Marked by an earlier sync
            await supabase
                .from('agents')
                .update({ config: { ...config, deleted_at_provider: new Date().toISOString() } })
                .eq('id', agent.id)
                .eq('agency_id', agencyId);
            result.kept.push(agent.name);
        }
    }
    return result;
}

/** When in doubt (a failed query), says yes, so nothing is deleted. */
async function hasHistory(supabase: SupabaseClient, agentId: string): Promise<boolean> {
    const checks = await Promise.all([
        ...DEPENDENTS.map((table) => supabase.from(table).select('id').eq('agent_id', agentId).limit(1)),
        supabase.from('phone_numbers').select('id').eq('status', 'active').or(`agent_id.eq.${agentId},inbound_agent_id.eq.${agentId},outbound_agent_id.eq.${agentId}`).limit(1),
    ]);
    return checks.some(({ data, error }) => !!error || !data || data.length > 0);
}

/** Collects what each workspace returned, so deleted agents are judged against all of them. */
export class ListedAgents {
    private listed = new Map<VoiceProvider, Set<string>>();
    private failed = new Set<VoiceProvider>();

    add(provider: VoiceProvider, ids: string[]) {
        const all = this.listed.get(provider) ?? new Set<string>();
        ids.forEach((id) => all.add(id));
        this.listed.set(provider, all);
    }

    fail(provider: VoiceProvider) {
        this.failed.add(provider);
    }

    /** Providers where every workspace answered */
    async handleDeleted(supabase: SupabaseClient, agencyId: string): Promise<RemovedAgents> {
        const total: RemovedAgents = { removed: [], kept: [] };
        for (const provider of Object.keys(PROVIDER_KEY_MAP) as VoiceProvider[]) {
            const listed = this.listed.get(provider);
            if (!listed || this.failed.has(provider)) continue;
            try {
                const { removed, kept } = await handleDeletedAgents(supabase, agencyId, provider, listed);
                total.removed.push(...removed);
                total.kept.push(...kept);
            } catch (err) {
                console.error(`[SYNC] Could not check for deleted ${provider} agents:`, err instanceof Error ? err.message : 'Unknown error');
            }
        }
        return total;
    }
}
