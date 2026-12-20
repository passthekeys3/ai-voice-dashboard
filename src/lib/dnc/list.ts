/**
 * Do-not-call list: server-side lookups and writes.
 *
 * The list belongs to an agency and blocks every call that agency places, from any
 * client or agent. Lookups THROW on a query error so callers can fail closed (not place
 * the call) instead of treating "could not read the list" as "not on the list".
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizePhoneToE164 } from '@/lib/validation/phone';
import type { DoNotCallSource } from '@/types/database';

export const DNC_BLOCKED_MESSAGE = 'This number is on your do-not-call list.';
export const DNC_LOOKUP_FAILED_MESSAGE = 'Could not check the do-not-call list, so the call was not placed. Try again shortly.';

const TABLE = 'do_not_call_numbers';
const IN_CHUNK = 200;
const WRITE_CHUNK = 500;

function toComparable(phone: string): string {
    const normalized = normalizePhoneToE164(phone);
    return 'phone' in normalized ? normalized.phone : phone;
}

/**
 * Which of `phones` are on the agency's list. Returned values are the normalized form of
 * the input (or the input itself when it cannot be normalized). Throws if the query fails.
 */
export async function findBlockedNumbers(
    supabase: SupabaseClient,
    agencyId: string,
    phones: string[],
): Promise<Set<string>> {
    const blocked = new Set<string>();
    const unique = Array.from(new Set(phones.map(toComparable)));

    for (let i = 0; i < unique.length; i += IN_CHUNK) {
        const chunk = unique.slice(i, i + IN_CHUNK);
        const { data, error } = await supabase
            .from(TABLE)
            .select('phone')
            .eq('agency_id', agencyId)
            .in('phone', chunk);
        if (error) {
            throw new Error(`Do-not-call lookup failed${error.code ? ` (${error.code})` : ''}`);
        }
        for (const row of (data ?? []) as { phone: string }[]) blocked.add(row.phone);
    }
    return blocked;
}

/** Whether one number is on the agency's list. Throws if the query fails. */
export async function isOnDoNotCallList(
    supabase: SupabaseClient,
    agencyId: string,
    phone: string,
): Promise<boolean> {
    const blocked = await findBlockedNumbers(supabase, agencyId, [phone]);
    return blocked.has(toComparable(phone));
}

export interface DoNotCallEntry {
    phone: string;
    source: DoNotCallSource;
    reason?: string | null;
    call_external_id?: string | null;
    created_by?: string | null;
}

/**
 * Add numbers to the list. Numbers already listed are left untouched.
 * Returns how many rows were actually added. Throws if a write fails.
 */
export async function addToDoNotCallList(
    supabase: SupabaseClient,
    agencyId: string,
    entries: DoNotCallEntry[],
): Promise<number> {
    let added = 0;
    for (let i = 0; i < entries.length; i += WRITE_CHUNK) {
        const rows = entries.slice(i, i + WRITE_CHUNK).map((e) => ({
            agency_id: agencyId,
            phone: toComparable(e.phone),
            source: e.source,
            reason: e.reason ? e.reason.slice(0, 200) : null,
            call_external_id: e.call_external_id ?? null,
            created_by: e.created_by ?? null,
        }));
        const { data, error } = await supabase
            .from(TABLE)
            .upsert(rows, { onConflict: 'agency_id,phone', ignoreDuplicates: true })
            .select('id');
        if (error) {
            throw new Error(`Do-not-call write failed${error.code ? ` (${error.code})` : ''}`);
        }
        added += (data ?? []).length;
    }
    return added;
}
