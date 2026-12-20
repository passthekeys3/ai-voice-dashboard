/**
 * Resolve the caller ID for an outbound call.
 *
 * Retell's create-phone-call requires from_number (E.164) and Vapi needs a
 * phoneNumberId, so a scheduled or campaign call has to name one. Order:
 *   1. the number picked for the call (scheduled_calls.from_number_id)
 *   2. a number assigned to the agent for outbound calls
 *   3. a number assigned to the agent at all
 * Only active numbers in the same agency count.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProvider } from '@/types';

export interface PhoneNumberRow {
    id: string;
    phone_number: string;
    external_id: string | null;
    provider: string | null;
    status: string | null;
    agent_id?: string | null;
    outbound_agent_id?: string | null;
}

/** The value each provider expects for the caller ID. */
export function callerIdForProvider(row: PhoneNumberRow, provider: VoiceProvider): string | undefined {
    if (provider === 'vapi') return row.external_id || undefined;
    return row.phone_number || undefined;
}

/** Pick the best number from candidates for this agent (pure, for tests). */
export function pickFromNumber(
    rows: PhoneNumberRow[],
    agentId: string,
    preferredId?: string | null,
): PhoneNumberRow | undefined {
    const active = rows.filter((r) => (r.status ?? 'active') === 'active');
    if (preferredId) {
        const preferred = active.find((r) => r.id === preferredId);
        if (preferred) return preferred;
    }
    return active.find((r) => r.outbound_agent_id === agentId)
        ?? active.find((r) => r.agent_id === agentId);
}

export async function resolveFromNumber(
    supabase: SupabaseClient,
    params: { agencyId: string; agentId: string; provider: VoiceProvider; fromNumberId?: string | null },
): Promise<string | undefined> {
    const { data, error } = await supabase
        .from('phone_numbers')
        .select('id, phone_number, external_id, provider, status, agent_id, outbound_agent_id')
        .eq('agency_id', params.agencyId)
        .eq('status', 'active')
        .limit(200);

    if (error || !data) return undefined;
    const row = pickFromNumber(data as PhoneNumberRow[], params.agentId, params.fromNumberId);
    return row ? callerIdForProvider(row, params.provider) : undefined;
}
