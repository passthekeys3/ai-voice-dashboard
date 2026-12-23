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

const TOLL_FREE = /^\+1(800|833|844|855|866|877|888)/;

/**
 * Retell's monthly price for a number (retellai.com/pricing, checked 2026-12-22).
 * Its API doesn't return one. 0 means Retell charges nothing we know of: the
 * user's own carrier bills a `custom` number.
 */
export function retellNumberCostCents(phone: Pick<RetellPhoneNumber, 'phone_number' | 'phone_number_type'>): number {
    if (!phone.phone_number_type?.startsWith('retell-')) return 0;
    return TOLL_FREE.test(phone.phone_number) ? 500 : 200;
}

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
        monthly_cost_cents: retellNumberCostCents(phone),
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
