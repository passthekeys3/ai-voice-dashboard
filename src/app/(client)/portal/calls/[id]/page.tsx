import type { Metadata } from 'next';

import { requireAuth } from '@/lib/auth';
import { callForClient, createCallsReader } from '@/lib/calls/client-view';
import { getUserPermissions } from '@/lib/permissions';
import { CallDetails } from '@/components/dashboard/CallDetails';
import { notFound } from 'next/navigation';
import { isValidUuid } from '@/lib/validation';

export const metadata: Metadata = { title: 'Call Details' };

export default async function ClientCallDetailPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = await params;
    if (!isValidUuid(id)) {
        notFound();
    }
    const user = await requireAuth();
    const supabase = await createCallsReader(user);
    const permissions = getUserPermissions(user);
    const showCosts = permissions.show_costs;

    const { data: row, error } = await supabase
        .from('calls')
        .select('*, agents!inner(name, provider, agency_id)')
        .eq('id', id)
        .eq('agents.agency_id', user.agency.id)
        .single();

    if (error || !row) {
        notFound();
    }

    // Verify agency access
    if (row.agents?.agency_id !== user.agency.id) {
        notFound();
    }

    // Client users can only view their calls
    if (!user.client || row.client_id !== user.client.id) {
        notFound();
    }

    const call = callForClient(row, permissions);

    return <CallDetails call={call} user={user} showCosts={showCosts} backHref="/portal/calls" />;
}
