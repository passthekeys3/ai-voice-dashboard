/**
 * Map provider phone numbers to phone_numbers rows for the nightly sync.
 *
 * `agentIds` maps a provider's agent id to our agents.id.
 */

import type { RetellPhoneNumber } from '@/lib/providers/retell';
import type { VapiPhoneNumber } from '@/lib/providers/vapi';
import type { BlandInboundNumber } from '@/lib/providers/bland';
import type { PhoneNumberUpsertRow } from './upsert';

type AgentIds = Map<string, string>;

const lookup = (agentIds: AgentIds, externalId: string | null | undefined) =>
    externalId ? agentIds.get(externalId) || null : null;

export function retellPhoneRow(agencyId: string, phone: RetellPhoneNumber, agentIds: AgentIds): PhoneNumberUpsertRow {
    // Prefer new weighted agent lists, fall back to deprecated fields
    const inbound = lookup(agentIds, phone.inbound_agents?.[0]?.agent_id ?? phone.inbound_agent_id);
    const outbound = lookup(agentIds, phone.outbound_agents?.[0]?.agent_id ?? phone.outbound_agent_id);
    return {
        agency_id: agencyId,
        external_id: phone.phone_number_id || phone.phone_number,
        phone_number: phone.phone_number,
        nickname: phone.nickname || null,
        provider: 'retell',
        status: 'active',
        agent_id: inbound,
        inbound_agent_id: inbound,
        outbound_agent_id: outbound,
        updated_at: new Date().toISOString(),
    };
}

// Vapi and Bland rows carry no outbound_agent_id: it is set only in our app,
// so sending it would erase the assignment.

export function vapiPhoneRow(agencyId: string, phone: VapiPhoneNumber, agentIds: AgentIds): PhoneNumberUpsertRow {
    const inbound = lookup(agentIds, phone.assistantId);
    return {
        agency_id: agencyId,
        external_id: phone.id,
        phone_number: phone.number,
        provider: 'vapi',
        status: 'active',
        agent_id: inbound,
        inbound_agent_id: inbound,
        updated_at: new Date().toISOString(),
    };
}

export function blandPhoneRow(agencyId: string, phone: BlandInboundNumber, agentIds: AgentIds): PhoneNumberUpsertRow {
    const inbound = lookup(agentIds, phone.pathway_id);
    return {
        agency_id: agencyId,
        external_id: phone.phone_number,
        phone_number: phone.phone_number,
        provider: 'bland',
        status: 'active',
        agent_id: inbound,
        inbound_agent_id: inbound,
        updated_at: new Date().toISOString(),
    };
}
