import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { safeParseJson } from '@/lib/validation';
import { normalizePhoneToE164 } from '@/lib/validation/phone';
import { detectTimezone } from '@/lib/timezone/detector';
import { nextAllowedCallTime } from '@/lib/timezone/calling-window';
import { withErrorHandling } from '@/lib/api/response';
import { isOnDoNotCallList, DNC_BLOCKED_MESSAGE, DNC_LOOKUP_FAILED_MESSAGE } from '@/lib/dnc/list';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// GET /api/scheduled-calls/[id] - Get a scheduled call
export const GET = withErrorHandling(async (request: NextRequest, { params }: RouteParams) => {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const { id } = await params;
        const supabase = await createClient();

        const { data: scheduledCall, error } = await supabase
            .from('scheduled_calls')
            .select('*, agent:agents(name, external_id)')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();

        if (error || !scheduledCall) {
            return NextResponse.json({ error: 'Scheduled call not found' }, { status: 404 });
        }

        return NextResponse.json({ data: scheduledCall });
    } catch (error) {
        console.error('Error fetching scheduled call:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
});

// PATCH /api/scheduled-calls/[id] - Update a scheduled call
export const PATCH = withErrorHandling(async (request: NextRequest, { params }: RouteParams) => {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const { id } = await params;
        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const body = bodyOrError;
        const supabase = await createClient();

        // Check if the call can be modified
        const { data: existingCall } = await supabase
            .from('scheduled_calls')
            .select('status, lead_timezone')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();

        if (!existingCall) {
            return NextResponse.json({ error: 'Scheduled call not found' }, { status: 404 });
        }

        if (existingCall.status !== 'pending') {
            return NextResponse.json({ error: 'Can only modify pending calls' }, { status: 400 });
        }

        const updateData: Record<string, unknown> = {
            updated_at: new Date().toISOString(),
        };

        if (body.to_number !== undefined) {
            const normalized = normalizePhoneToE164(body.to_number);
            if ('error' in normalized) {
                return NextResponse.json({ error: normalized.error }, { status: 400 });
            }
            try {
                if (await isOnDoNotCallList(supabase, user.agency.id, normalized.phone)) {
                    return NextResponse.json({ error: DNC_BLOCKED_MESSAGE, code: 'do_not_call' }, { status: 409 });
                }
            } catch (err) {
                console.error('Do-not-call lookup failed:', err instanceof Error ? err.message : 'Unknown error');
                return NextResponse.json({ error: DNC_LOOKUP_FAILED_MESSAGE, code: 'do_not_call_check_failed' }, { status: 503 });
            }
            updateData.to_number = normalized.phone;
            updateData.lead_timezone = detectTimezone(normalized.phone);
        }
        if (body.contact_name !== undefined) updateData.contact_name = body.contact_name;
        if (body.scheduled_at !== undefined) {
            const scheduledDate = new Date(body.scheduled_at);
            if (scheduledDate < new Date()) {
                return NextResponse.json({ error: 'Scheduled time must be in the future' }, { status: 400 });
            }
            const timeZone = 'lead_timezone' in updateData ? updateData.lead_timezone as string | null : existingCall.lead_timezone;
            updateData.scheduled_at = (nextAllowedCallTime(user.agency.calling_window, timeZone, scheduledDate) ?? scheduledDate).toISOString();
        }
        if (body.notes !== undefined) updateData.notes = body.notes;
        if (body.status !== undefined) {
            // Only allow user-settable statuses; in_progress/failed/completed are set by internal processes
            const USER_SETTABLE_STATUSES = ['pending', 'cancelled'];
            if (!USER_SETTABLE_STATUSES.includes(body.status)) {
                return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
            }
            updateData.status = body.status;
        }

        const { data: scheduledCall, error } = await supabase
            .from('scheduled_calls')
            .update(updateData)
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .select('*, agent:agents(name, external_id)')
            .single();

        if (error) {
            console.error('Error updating scheduled call:', error.code);
            return NextResponse.json({ error: 'Failed to update scheduled call' }, { status: 500 });
        }

        return NextResponse.json({ data: scheduledCall });
    } catch (error) {
        console.error('Error updating scheduled call:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
});

// DELETE /api/scheduled-calls/[id] - Cancel/delete a scheduled call
export const DELETE = withErrorHandling(async (request: NextRequest, { params }: RouteParams) => {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const { id } = await params;
        const supabase = await createClient();

        // Check if call is pending
        const { data: existingCall } = await supabase
            .from('scheduled_calls')
            .select('status')
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .single();

        if (!existingCall) {
            return NextResponse.json({ error: 'Scheduled call not found' }, { status: 404 });
        }

        if (existingCall.status === 'in_progress') {
            return NextResponse.json({ error: 'Cannot cancel a call in progress' }, { status: 400 });
        }

        // Mark as cancelled instead of deleting for audit
        const { error } = await supabase
            .from('scheduled_calls')
            .update({
                status: 'cancelled',
                updated_at: new Date().toISOString(),
            })
            .eq('id', id)
            .eq('agency_id', user.agency.id);

        if (error) {
            console.error('Error cancelling scheduled call:', error.code);
            return NextResponse.json({ error: 'Failed to delete scheduled call' }, { status: 500 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error cancelling scheduled call:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
});
