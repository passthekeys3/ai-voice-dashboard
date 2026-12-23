import type { Metadata } from 'next';

import { requireAuth, isAgencyAdmin } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getUserPermissions } from '@/lib/permissions';
import { CallDetails } from '@/components/dashboard/CallDetails';
import { notFound } from 'next/navigation';
import { isValidUuid } from '@/lib/validation';

export const metadata: Metadata = { title: 'Call Details' };

export default async function CallDetailPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    if (!isValidUuid(id)) {
        notFound();
    }
    const user = await requireAuth();
    const supabase = await createClient();
    const isAdmin = isAgencyAdmin(user);
    const permissions = getUserPermissions(user);
    const showCosts = isAdmin || permissions.show_costs;

    const { data: call, error } = await supabase
        .from('calls')
        .select('*, agents(name, provider, agency_id), clients(name)')
        .eq('id', id)
        .single();

    if (error || !call) {
        notFound();
    }

    // Verify agency access
    if (call.agents?.agency_id !== user.agency.id) {
        notFound();
    }

    // Client users can only view their calls
    if (!isAdmin && call.client_id !== user.client?.id) {
        notFound();
    }

    return <CallDetails call={call} user={user} showCosts={showCosts} backHref="/calls" />;
}
