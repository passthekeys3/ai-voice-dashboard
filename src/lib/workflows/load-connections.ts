import { createServiceClient } from '@/lib/supabase/server';
import { unavailableIntegrations } from '@/lib/integrations/availability';
import { isSmsConfigured } from './actions/communication';
import type { ConnectionKey, ConnectionState, WorkflowConnections } from './connections';
import type { AgencyIntegrations } from '@/types';

const INTEGRATIONS = ['ghl', 'hubspot', 'google_calendar', 'calendly', 'slack'] as const satisfies readonly ConnectionKey[];

/**
 * What an agency's workflows can use. A call uses its client's own connection before
 * the agency's, so without `clientId` a connection on any client counts. Server only.
 */
export async function loadWorkflowConnections(
    agencyId: string,
    agencyIntegrations: AgencyIntegrations | null | undefined,
    clientId?: string,
): Promise<WorkflowConnections> {
    let query = createServiceClient().from('clients').select('integrations').eq('agency_id', agencyId);
    if (clientId) query = query.eq('id', clientId);
    const { data: clients } = await query;

    const sources = [agencyIntegrations, ...(clients ?? []).map(c => c.integrations as AgencyIntegrations | null)];
    const unavailable = unavailableIntegrations();
    const states = INTEGRATIONS.map((key): [ConnectionKey, ConnectionState] => [
        key,
        sources.some(s => s?.[key]?.enabled) ? 'connected' : unavailable.includes(key) ? 'unavailable' : 'not_connected',
    ]);
    return { ...Object.fromEntries(states), sms: isSmsConfigured() ? 'connected' : 'unavailable' } as WorkflowConnections;
}
