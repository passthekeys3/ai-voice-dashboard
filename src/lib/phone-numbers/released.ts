/** Numbers that are gone from the provider, and giving one up from our side. */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProvider } from '@/types';
import type { Workspace } from '@/lib/providers/workspaces';
import { getBlandPhoneNumber } from '@/lib/providers/bland';
import { deleteRetellPhoneNumber, getRetellPhoneNumber } from '@/lib/providers/retell';
import { deleteVapiPhoneNumber, getVapiPhoneNumber } from '@/lib/providers/vapi';

interface SavedNumber {
    external_id: string | null;
    phone_number: string;
    provider: string;
}

/** One sync looks up at most this many missing numbers per provider */
const MAX_CHECKS = 25;

// Retell and Bland identify a number by the number itself, Vapi by its own ID
const ACTIONS: Partial<Record<VoiceProvider, Record<'get' | 'delete', (key: string, number: SavedNumber) => Promise<unknown>>>> = {
    retell: {
        get: (key, n) => getRetellPhoneNumber(key, n.phone_number),
        delete: (key, n) => deleteRetellPhoneNumber(key, n.phone_number),
    },
    vapi: {
        get: (key, n) => getVapiPhoneNumber(key, n.external_id ?? ''),
        delete: (key, n) => deleteVapiPhoneNumber(key, n.external_id ?? ''),
    },
    bland: {
        get: (key, n) => getBlandPhoneNumber(key, n.phone_number),
        // Bland's API can't give up a number bought there, so it has to be done in Bland
        delete: async () => { throw new Error('Bland numbers can only be released in Bland'); },
    },
};

/** Retell answers 422 "Cannot find requested asset" for a number the workspace doesn't have */
function isNotFound(provider: string, err: unknown): boolean {
    const status = err instanceof Error ? /error: (\d{3})$/.exec(err.message)?.[1] : undefined;
    return status === '404' || (provider === 'retell' && status === '422');
}

/** True only when every workspace says it doesn't have the number. Any other failure means no. */
async function isGone(number: SavedNumber, workspaces: Workspace[]): Promise<boolean> {
    const lookUp = ACTIONS[number.provider as VoiceProvider]?.get;
    const own = workspaces.filter((w) => w.provider === number.provider);
    if (!lookUp || own.length === 0) return false;
    for (const { apiKey } of own) {
        try {
            await lookUp(apiKey, number);
            return false;
        } catch (err) {
            if (!isNotFound(number.provider, err)) return false;
        }
    }
    return true;
}

/**
 * Take a number out of whichever workspace has it.
 *
 * @returns 'released', 'gone' when no workspace had it, or 'no_key' when we can't reach the provider
 * @throws when a provider refused or didn't answer, so the number may still be active and billed
 */
export async function releaseAtProvider(number: SavedNumber, workspaces: Workspace[]): Promise<'released' | 'gone' | 'no_key'> {
    const release = ACTIONS[number.provider as VoiceProvider]?.delete;
    const own = workspaces.filter((w) => w.provider === number.provider);
    if (!release || own.length === 0) return 'no_key';
    for (const { apiKey } of own) {
        try {
            await release(apiKey, number);
            return 'released';
        } catch (err) {
            if (!isNotFound(number.provider, err)) throw err;
        }
    }
    return 'gone';
}

/** Collects what each workspace returned, so missing numbers are judged against all of them. */
export class ListedNumbers {
    private listed = new Map<string, Set<string>>();
    private failed = new Set<string>();

    add(provider: VoiceProvider, numbers: { external_id: string; phone_number: string }[]) {
        const all = this.listed.get(provider) ?? new Set<string>();
        numbers.forEach((n) => all.add(n.external_id).add(n.phone_number));
        this.listed.set(provider, all);
    }

    fail(provider: VoiceProvider) {
        this.failed.add(provider);
    }

    /**
     * Mark numbers as released when they were deleted at the provider. The row stays, and a later
     * sync makes it active again if the number comes back.
     */
    async handleReleased(supabase: SupabaseClient, agencyId: string, workspaces: Workspace[]): Promise<string[]> {
        const released: string[] = [];
        for (const [provider, listed] of this.listed) {
            if (this.failed.has(provider)) continue;
            const { data, error } = await supabase
                .from('phone_numbers')
                .select('id, external_id, phone_number, provider')
                .eq('agency_id', agencyId)
                .eq('provider', provider)
                .eq('status', 'active');
            if (error) {
                console.error(`[SYNC] Could not check for released ${provider} numbers:`, error.code);
                continue;
            }
            const missing = ((data ?? []) as (SavedNumber & { id: string })[])
                // No external_id means it never came from a provider, like the demo agency's made-up numbers
                .filter((n) => n.external_id && !listed.has(n.external_id) && !listed.has(n.phone_number))
                .slice(0, MAX_CHECKS);
            for (const number of missing) {
                if (!(await isGone(number, workspaces))) continue;
                const { error: updateError } = await supabase
                    .from('phone_numbers')
                    .update({ status: 'released', updated_at: new Date().toISOString() })
                    .eq('id', number.id)
                    .eq('agency_id', agencyId);
                if (updateError) console.error('[SYNC] Could not mark a number as released:', updateError.code);
                else released.push(number.phone_number);
            }
        }
        return released;
    }
}
