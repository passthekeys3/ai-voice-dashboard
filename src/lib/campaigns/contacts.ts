/**
 * Outbound campaign helpers: parse an uploaded contact list and plan when
 * each contact is dialed. Pure functions, shared by the browser (preview)
 * and the API (authoritative validation).
 */

import type { CallingWindowConfig } from '@/types/database';
import { nextAllowedCallTime } from '@/lib/timezone/calling-window';
import { normalizePhoneToE164 } from '@/lib/validation/phone';

export const MAX_CAMPAIGN_CONTACTS = 1000;
export const MAX_CONTACT_VARIABLES = 20;
export const MAX_VARIABLE_LENGTH = 200;
/** The scheduler runs every 5 minutes; one batch is dialed per run. */
export const BATCH_INTERVAL_MINUTES = 5;
export const DEFAULT_CALLS_PER_BATCH = 10;
export const MAX_CALLS_PER_BATCH = 50;

export interface CampaignContact {
    phone: string;
    name?: string;
    /** Per-contact values passed to the agent as dynamic variables */
    variables?: Record<string, string>;
}

export interface ContactIssue {
    row: number; // 1-based row in the source (header is row 1)
    reason: string;
}

export interface ParsedContacts {
    contacts: CampaignContact[];
    issues: ContactIssue[];
    duplicates: number;
    truncated: number;
}

export const PHONE_HEADERS = ['phone', 'phone_number', 'phonenumber', 'number', 'mobile', 'cell', 'to_number', 'telephone'];
const NAME_HEADERS = ['name', 'contact_name', 'full_name', 'fullname'];
const FIRST_NAME_HEADERS = ['first_name', 'firstname', 'first'];
const LAST_NAME_HEADERS = ['last_name', 'lastname', 'last', 'surname'];

/** Parse CSV text (RFC 4180-ish: quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;
    const src = text.replace(/^\uFEFF/, '');

    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (inQuotes) {
            if (ch === '"') {
                if (src[i + 1] === '"') {
                    field += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                field += ch;
            }
            continue;
        }
        if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(field);
            field = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && src[i + 1] === '\n') i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else {
            field += ch;
        }
    }
    if (field !== '' || row.length > 0) {
        row.push(field);
        rows.push(row);
    }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Turn a header into a safe variable key: lower snake case, letters/digits/underscore. */
export function toVariableKey(header: string): string {
    return header
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);
}

/**
 * Validate and normalize a list of contacts: E.164 phones, de-duplicated,
 * capped at MAX_CAMPAIGN_CONTACTS, variables limited in count and length.
 */
export function cleanContacts(
    input: { phone?: unknown; name?: unknown; variables?: unknown; row?: number }[],
): ParsedContacts {
    const contacts: CampaignContact[] = [];
    const issues: ContactIssue[] = [];
    const seen = new Set<string>();
    let duplicates = 0;
    let truncated = 0;

    input.forEach((raw, index) => {
        const row = raw.row ?? index + 1;
        const phoneRaw = typeof raw.phone === 'string' ? raw.phone.trim() : '';
        if (!phoneRaw) {
            issues.push({ row, reason: 'Missing phone number' });
            return;
        }
        const normalized = normalizePhoneToE164(phoneRaw);
        if ('error' in normalized) {
            issues.push({ row, reason: `Invalid phone number "${phoneRaw.slice(0, 30)}"` });
            return;
        }
        if (seen.has(normalized.phone)) {
            duplicates++;
            return;
        }
        if (contacts.length >= MAX_CAMPAIGN_CONTACTS) {
            truncated++;
            return;
        }
        seen.add(normalized.phone);

        const contact: CampaignContact = { phone: normalized.phone };
        if (typeof raw.name === 'string' && raw.name.trim()) {
            contact.name = raw.name.trim().slice(0, 120);
        }
        if (raw.variables && typeof raw.variables === 'object' && !Array.isArray(raw.variables)) {
            const vars: Record<string, string> = {};
            for (const [k, v] of Object.entries(raw.variables as Record<string, unknown>)) {
                if (Object.keys(vars).length >= MAX_CONTACT_VARIABLES) break;
                const key = toVariableKey(k);
                if (!key || v === null || v === undefined) continue;
                const value = String(v).trim().slice(0, MAX_VARIABLE_LENGTH);
                if (value) vars[key] = value;
            }
            if (Object.keys(vars).length > 0) contact.variables = vars;
        }
        contacts.push(contact);
    });

    return { contacts, issues, duplicates, truncated };
}

/**
 * Parse a CSV contact list. The first row must be a header with a phone
 * column (phone, phone_number, number, mobile, ...). A name column, or first
 * and last name columns, fill the contact name; every other column becomes
 * a dynamic variable for the agent (e.g. "appointment_date").
 */
export function parseContactsCsv(text: string): ParsedContacts & { headerError?: string } {
    const rows = parseCsv(text);
    if (rows.length === 0) {
        return { contacts: [], issues: [], duplicates: 0, truncated: 0, headerError: 'The file is empty.' };
    }

    const headers = rows[0].map((h) => toVariableKey(h));
    const phoneIdx = headers.findIndex((h) => PHONE_HEADERS.includes(h));
    if (phoneIdx === -1) {
        return {
            contacts: [],
            issues: [],
            duplicates: 0,
            truncated: 0,
            headerError: 'No phone column found. Add a header row with a column named "phone".',
        };
    }
    const nameIdx = headers.findIndex((h) => NAME_HEADERS.includes(h));
    const firstIdx = headers.findIndex((h) => FIRST_NAME_HEADERS.includes(h));
    const lastIdx = headers.findIndex((h) => LAST_NAME_HEADERS.includes(h));

    const input = rows.slice(1).map((cells, i) => {
        const get = (idx: number) => (idx >= 0 ? (cells[idx] ?? '').trim() : '');
        const name = nameIdx >= 0
            ? get(nameIdx)
            : [get(firstIdx), get(lastIdx)].filter(Boolean).join(' ');
        const variables: Record<string, string> = {};
        headers.forEach((h, idx) => {
            if (idx === phoneIdx || idx === nameIdx || !h) return;
            const value = get(idx);
            if (value) variables[h] = value;
        });
        return { phone: get(phoneIdx), name, variables, row: i + 2 };
    });

    return cleanContacts(input);
}

/**
 * When each contact is dialed: callsPerBatch contacts per scheduler run, one run every
 * BATCH_INTERVAL_MINUTES, starting at `start`. With calling hours on, each contact gets the first
 * free place when it's calling hours where they are, so the pace holds across nights and weekends.
 */
export function planCallTimes(
    timeZones: (string | null | undefined)[],
    start: Date,
    callsPerBatch: number,
    callingWindow?: CallingWindowConfig | null,
): Date[] {
    const perBatch = Math.min(Math.max(Math.floor(callsPerBatch) || 1, 1), MAX_CALLS_PER_BATCH);
    const step = BATCH_INTERVAL_MINUTES * 60_000;
    const planned = new Map<number, number>(); // batch -> calls in it
    const reached = new Map<string, number>(); // time zone -> first batch still worth trying

    return timeZones.map((timeZone) => {
        const key = timeZone ?? '';
        let batch = reached.get(key) ?? 0;
        for (;;) {
            if ((planned.get(batch) ?? 0) >= perBatch) {
                batch++;
                continue;
            }
            const next = nextAllowedCallTime(callingWindow, timeZone, new Date(start.getTime() + batch * step));
            if (!next) break;
            batch = Math.max(batch + 1, Math.ceil((next.getTime() - start.getTime()) / step));
        }
        reached.set(key, batch);
        planned.set(batch, (planned.get(batch) ?? 0) + 1);
        return new Date(start.getTime() + batch * step);
    });
}

/** The latest of the planned times. With contacts in several time zones it isn't always the last one. */
export function lastCallTime(times: Date[]): Date | undefined {
    return times.length > 0 ? new Date(times.reduce((latest, time) => Math.max(latest, time.getTime()), 0)) : undefined;
}

export type CampaignDisplayStatus = 'scheduled' | 'running' | 'paused' | 'cancelled' | 'completed';

export interface CampaignCounts {
    pending: number;
    paused: number;
    in_progress: number;
    completed: number;
    failed: number;
    cancelled: number;
}

export function emptyCounts(): CampaignCounts {
    return { pending: 0, paused: 0, in_progress: 0, completed: 0, failed: 0, cancelled: 0 };
}

/** What to show for a campaign, from its stored status and its calls' statuses. */
export function campaignDisplayStatus(
    status: string,
    counts: CampaignCounts,
    startsAt: string,
    now: Date = new Date(),
): CampaignDisplayStatus {
    if (status === 'cancelled') return 'cancelled';
    if (status === 'paused') return 'paused';
    const open = counts.pending + counts.paused + counts.in_progress;
    if (open === 0) return 'completed';
    if (counts.completed + counts.failed === 0 && new Date(startsAt) > now) return 'scheduled';
    return 'running';
}
