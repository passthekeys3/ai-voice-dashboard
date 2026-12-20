import type { createClient } from '@/lib/supabase/server';
import { getSetupChecklist, type Checklist } from './checklist';

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

interface LoadChecklistOptions {
    agencyId: string;
    hasProviderKey: boolean;
    /** Agents already loaded by the page, or null if that query failed or was skipped. */
    agentCount: number | null;
    /** True if the page already knows the agency has at least one call (any period). */
    knownHasCalls: boolean;
}

/**
 * Load the counts behind the setup checklist with head/count queries, scoped to the agency.
 * A failed query yields 0 for that count, so a step is never ticked by mistake
 * and the page still renders.
 */
export async function loadSetupChecklist(
    supabase: ServerSupabase,
    { agencyId, hasProviderKey, agentCount, knownHasCalls }: LoadChecklistOptions,
): Promise<Checklist> {
    const safe = async <T>(run: () => PromiseLike<{ count: number | null; data?: T; error: unknown }>) => {
        try {
            const res = await run();
            if (res.error) return null;
            return res;
        } catch {
            return null;
        }
    };

    const [agents, clients, clientUsers, calls] = await Promise.all([
        agentCount === null
            ? safe(() => supabase.from('agents').select('id', { count: 'exact', head: true }).eq('agency_id', agencyId))
            : Promise.resolve(null),
        // Not head-only: we also want one id so the invite step can link to a client page.
        safe(() => supabase.from('clients').select('id', { count: 'exact' }).eq('agency_id', agencyId).limit(1)),
        safe(() =>
            supabase
                .from('profiles')
                .select('id', { count: 'exact', head: true })
                .eq('agency_id', agencyId)
                .in('role', ['client_admin', 'client_member']),
        ),
        knownHasCalls
            ? Promise.resolve(null)
            : safe(() =>
                supabase
                    .from('calls')
                    .select('id, agents!inner(agency_id)', { count: 'exact', head: true })
                    .eq('agents.agency_id', agencyId),
            ),
    ]);

    const clientRows = (clients?.data ?? []) as { id: string }[];

    return getSetupChecklist({
        hasProviderKey,
        agentCount: agentCount ?? agents?.count ?? 0,
        clientCount: clients?.count ?? 0,
        clientUserCount: clientUsers?.count ?? 0,
        callCount: knownHasCalls ? 1 : calls?.count ?? 0,
        firstClientId: clientRows[0]?.id ?? null,
    });
}
