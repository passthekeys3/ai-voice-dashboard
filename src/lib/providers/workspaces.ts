import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProvider } from '@/types';
import { PROVIDER_KEY_MAP, PROVIDER_KEY_SELECT } from '@/lib/constants/config';
import { decrypt } from '@/lib/crypto';
import { getPoolKey } from '@/lib/providers/retell-pool';

export interface Workspace {
    provider: VoiceProvider;
    apiKey: string;
}

/**
 * Every provider workspace that belongs to an agency: its own keys, the one we gave it, and its
 * clients' keys. The PLATFORM_* env keys are left out because several agencies share them.
 *
 * @param supabase  Service client: the caller must have checked the user's agency
 */
export async function listWorkspaces(supabase: SupabaseClient, agencyId: string): Promise<Workspace[]> {
    const [agency, clients, poolKey] = await Promise.all([
        supabase.from('agencies').select(PROVIDER_KEY_SELECT).eq('id', agencyId).single(),
        supabase.from('clients').select(PROVIDER_KEY_SELECT).eq('agency_id', agencyId),
        getPoolKey(agencyId),
    ]);
    // Half a list would make numbers in the other half look deleted
    if (agency.error || clients.error) throw new Error('Could not load provider keys');

    const found = new Map<string, Workspace>();
    const add = (provider: VoiceProvider, apiKey: string | null | undefined) => {
        if (apiKey) found.set(`${provider}:${apiKey}`, { provider, apiKey });
    };
    const rows = [agency.data, ...(clients.data ?? [])] as unknown as Record<string, string | null>[];
    for (const row of rows) {
        for (const [provider, field] of Object.entries(PROVIDER_KEY_MAP) as [VoiceProvider, string][]) {
            add(provider, decrypt(row[field]) ?? row[field]);
        }
    }
    add('retell', poolKey);
    return [...found.values()];
}
