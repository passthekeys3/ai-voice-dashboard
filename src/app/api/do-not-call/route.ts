import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { safeParseJson } from '@/lib/validation';
import { addToDoNotCallList } from '@/lib/dnc/list';
import { parseDncArray, MAX_DNC_IMPORT } from '@/lib/dnc/parse';

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

function intParam(value: string | null, fallback: number, min: number, max: number): number {
    const n = Number.parseInt(value ?? '', 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(n, min), max);
}

// GET /api/do-not-call?page=1&page_size=50&q=415 - The agency's list, newest first
export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const { searchParams } = new URL(request.url);
        const page = intParam(searchParams.get('page'), 1, 1, 100_000);
        const pageSize = intParam(searchParams.get('page_size'), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE);
        // Digits only: the search text never reaches the query as anything but a plain value
        const digits = (searchParams.get('q') ?? '').replace(/\D/g, '').slice(0, 15);

        const supabase = await createClient();
        let query = supabase
            .from('do_not_call_numbers')
            .select('id, phone, source, reason, call_external_id, created_at', { count: 'exact' })
            .eq('agency_id', user.agency.id);
        if (digits) query = query.like('phone', `%${digits}%`);

        const from = (page - 1) * pageSize;
        const { data, error, count } = await query
            .order('created_at', { ascending: false })
            .range(from, from + pageSize - 1);

        if (error) {
            console.error('Do-not-call list error:', error.code);
            return NextResponse.json({ error: 'Failed to load the do-not-call list' }, { status: 500 });
        }

        return NextResponse.json({ data: data ?? [], total: count ?? 0, page, page_size: pageSize });
    } catch (error) {
        console.error('Error listing do-not-call numbers:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// POST /api/do-not-call - Add one number ({ phone, reason? }) or many ({ phones: string[] })
export async function POST(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const body = bodyOrError as Record<string, unknown>;

        let values: string[];
        let source: 'manual' | 'import';
        let reason: string | null = null;

        if (Array.isArray(body.phones)) {
            if (body.phones.length === 0) return NextResponse.json({ error: 'Add at least one phone number' }, { status: 400 });
            if (body.phones.length > MAX_DNC_IMPORT) {
                return NextResponse.json({ error: `Up to ${MAX_DNC_IMPORT.toLocaleString('en-US')} numbers at a time` }, { status: 400 });
            }
            values = body.phones.map((p) => (typeof p === 'string' ? p : ''));
            source = 'import';
        } else if (typeof body.phone === 'string' && body.phone.trim()) {
            values = [body.phone];
            source = 'manual';
        } else {
            return NextResponse.json({ error: 'Provide a phone number or a list of phones' }, { status: 400 });
        }

        if (body.reason !== undefined && body.reason !== null) {
            if (typeof body.reason !== 'string' || body.reason.length > 200) {
                return NextResponse.json({ error: 'Reason must be 200 characters or fewer' }, { status: 400 });
            }
            reason = body.reason.trim() || null;
        }

        const parsed = parseDncArray(values);
        if (source === 'manual' && parsed.phones.length === 0) {
            return NextResponse.json({ error: 'Invalid phone number format. Expected E.164 (e.g., +14155551234)' }, { status: 400 });
        }

        const supabase = await createClient();
        let added = 0;
        try {
            added = await addToDoNotCallList(
                supabase,
                user.agency.id,
                parsed.phones.map((phone) => ({ phone, source, reason, created_by: user.id })),
            );
        } catch (err) {
            console.error('Do-not-call add error:', err instanceof Error ? err.message : 'Unknown error');
            return NextResponse.json({ error: 'Failed to update the do-not-call list' }, { status: 500 });
        }

        return NextResponse.json({
            data: {
                added,
                already_listed: parsed.phones.length - added,
                invalid: parsed.invalid.length,
            },
        }, { status: added > 0 ? 201 : 200 });
    } catch (error) {
        console.error('Error adding do-not-call numbers:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
