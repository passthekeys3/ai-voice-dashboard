/**
 * Shared auth for the per-client report API routes: signed in, agency staff, valid id, and the
 * client belongs to the user's agency.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { badRequest, forbidden, notFound, unauthorized } from '@/lib/api/response';
import { isValidUuid } from '@/lib/validation';
import type { AuthUser } from '@/types';

export interface ReportClientRow {
    id: string;
    name: string;
    email: string | null;
    report_enabled: boolean | null;
    report_recipients: string[] | null;
}

export async function authorizeReportClient(
    params: Promise<{ id: string }> | undefined,
): Promise<
    | { user: AuthUser; client: ReportClientRow; supabase: Awaited<ReturnType<typeof createClient>>; response?: undefined }
    | { response: NextResponse }
> {
    const user = await getCurrentUser();
    if (!user) return { response: unauthorized() };
    if (!isAgencyAdmin(user)) return { response: forbidden() };

    const { id } = await params!;
    if (!isValidUuid(id)) return { response: badRequest('Invalid ID format') };

    const supabase = await createClient();
    const { data: client, error } = await supabase
        .from('clients')
        .select('id, name, email, report_enabled, report_recipients')
        .eq('id', id)
        .eq('agency_id', user.agency.id)
        .single();
    if (error || !client) return { response: notFound('Client') };

    return { user, client: client as ReportClientRow, supabase };
}
