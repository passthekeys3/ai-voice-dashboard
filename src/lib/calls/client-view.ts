/**
 * What a client login may see of a call. The agency decides who sees costs, transcripts and
 * recordings, so anything switched off must never reach the client's browser: hiding it on
 * screen is not enough.
 */

import type { AuthUser, Call, ClientPermissions } from '@/types';
import { isAgencyAdmin } from '@/lib/auth';
import { createClient, createServiceClient } from '@/lib/supabase/server';

/**
 * Listed one by one so a column added later stays private until someone adds it here.
 * `metadata` can hold provider costs, call control links and webhook addresses.
 */
const ALWAYS_VISIBLE = [
    'id', 'agent_id', 'client_id', 'external_id', 'provider', 'status', 'direction', 'duration_seconds',
    'from_number', 'to_number', 'sentiment', 'call_score', 'started_at', 'ended_at', 'created_at',
    'agents', 'clients',
] as const;

type Row = Record<string, unknown>;

export function callForClient<T extends object>(call: T, permissions: ClientPermissions): T {
    const row = call as Row;
    const visible: string[] = [
        ...ALWAYS_VISIBLE,
        ...(permissions.show_costs ? ['cost_cents'] : []),
        ...(permissions.show_transcripts ? ['transcript', 'summary'] : []),
        ...(permissions.allow_playback ? ['audio_url'] : []),
    ];
    const result: Row = {};
    for (const key of visible) if (key in row) result[key] = row[key];

    const outcome = (row.metadata as Call['metadata'] | null)?.ai_analysis?.call_outcome;
    if (typeof outcome === 'string') result.metadata = { ai_analysis: { call_outcome: outcome } };
    return result as T;
}

/**
 * Database access for reading `calls`. Client logins have no direct access to the table (they
 * could read hidden columns with it), so the server reads for them. That skips row-level
 * security: ALWAYS filter by the user's own client, and pass rows through `callForClient`.
 */
export async function createCallsReader(user: AuthUser) {
    return isAgencyAdmin(user) ? createClient() : createServiceClient();
}
