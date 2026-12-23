/**
 * Save provider phone numbers for one agency without ON CONFLICT.
 *
 * phone_numbers has no unique constraint on (agency_id, external_id), only a
 * partial unique index on external_id, so `.upsert(..., { onConflict:
 * 'agency_id,external_id' })` failed with Postgres 42P10 on every nightly
 * sync. Match existing rows by external_id, then by phone number, and update
 * those; insert the rest.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export interface PhoneNumberUpsertRow {
    agency_id: string;
    external_id: string;
    phone_number: string;
    provider: string;
    status: string;
    agent_id: string | null;
    inbound_agent_id: string | null;
    /** Retell only; omitted elsewhere so the app's own assignment is kept */
    outbound_agent_id?: string | null;
    nickname?: string | null;
    /** Retell only; the other providers don't say what a number costs */
    monthly_cost_cents?: number;
    updated_at: string;
}

export interface ExistingPhoneRow {
    id: string;
    external_id: string | null;
    phone_number: string;
}

/** Split rows into updates (with the existing id) and inserts (pure, for tests). */
export function planPhoneUpserts(rows: PhoneNumberUpsertRow[], existing: ExistingPhoneRow[]) {
    const byExternal = new Map(existing.filter((e) => e.external_id).map((e) => [e.external_id as string, e.id]));
    const byNumber = new Map(existing.map((e) => [e.phone_number, e.id]));
    const updates: { id: string; row: PhoneNumberUpsertRow }[] = [];
    const inserts: PhoneNumberUpsertRow[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
        if (!row.phone_number || seen.has(row.external_id)) continue;
        seen.add(row.external_id);
        const id = byExternal.get(row.external_id) ?? byNumber.get(row.phone_number);
        if (id) updates.push({ id, row });
        else inserts.push(row);
    }
    return { updates, inserts };
}

export async function upsertAgencyPhoneNumbers(
    supabase: SupabaseClient,
    agencyId: string,
    rows: PhoneNumberUpsertRow[],
): Promise<{ saved: number; added: number; errors: string[] }> {
    if (rows.length === 0) return { saved: 0, added: 0, errors: [] };
    const { data: existing, error } = await supabase
        .from('phone_numbers')
        .select('id, external_id, phone_number')
        .eq('agency_id', agencyId);
    if (error) return { saved: 0, added: 0, errors: [error.code ?? 'select_failed'] };

    const { updates, inserts } = planPhoneUpserts(rows, (existing ?? []) as ExistingPhoneRow[]);
    const errors: string[] = [];
    let saved = 0;
    let added = 0;

    for (const { id, row } of updates) {
        const { error: updateError } = await supabase.from('phone_numbers').update(row).eq('id', id).eq('agency_id', agencyId);
        if (updateError) errors.push(updateError.code ?? 'update_failed');
        else saved++;
    }
    if (inserts.length > 0) {
        const { error: insertError } = await supabase.from('phone_numbers').insert(inserts);
        if (insertError) errors.push(insertError.code ?? 'insert_failed');
        else added = inserts.length;
    }
    return { saved: saved + added, added, errors };
}
