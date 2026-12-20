import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { isValidUuid } from '@/lib/validation';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// DELETE /api/do-not-call/[id] - Remove a number from the agency's list
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const { id } = await params;
        if (!isValidUuid(id)) return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });

        const supabase = await createClient();
        const { data, error } = await supabase
            .from('do_not_call_numbers')
            .delete()
            .eq('id', id)
            .eq('agency_id', user.agency.id)
            .select('id');

        if (error) {
            console.error('Do-not-call delete error:', error.code);
            return NextResponse.json({ error: 'Failed to remove the number' }, { status: 500 });
        }
        if (!data || data.length === 0) {
            return NextResponse.json({ error: 'Number not found' }, { status: 404 });
        }
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error removing do-not-call number:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
