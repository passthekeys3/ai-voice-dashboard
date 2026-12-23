import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { listVapiPhoneNumbers } from '@/lib/providers/vapi';
import { listRetellPhoneNumbers } from '@/lib/providers/retell';
import { listBlandPhoneNumbers } from '@/lib/providers/bland';
import { listWorkspaces, type Workspace } from '@/lib/providers/workspaces';
import { withErrorHandling } from '@/lib/api/response';
import { PROVIDER_LABELS } from '@/lib/constants/config';
import { ListedNumbers } from '@/lib/phone-numbers/released';
import { blandPhoneRow, retellPhoneRow, vapiPhoneRow } from '@/lib/phone-numbers/rows';
import { upsertAgencyPhoneNumbers, type PhoneNumberUpsertRow } from '@/lib/phone-numbers/upsert';

async function listRows({ provider, apiKey }: Workspace, agencyId: string, agentIds: Map<string, string>): Promise<PhoneNumberUpsertRow[] | null> {
    switch (provider) {
        case 'retell': return (await listRetellPhoneNumbers(apiKey)).map((n) => retellPhoneRow(agencyId, n, agentIds));
        // Vapi's virtual (SIP) numbers have no phone number, so there is nothing to show
        case 'vapi': return (await listVapiPhoneNumbers(apiKey)).filter((n) => n.number).map((n) => vapiPhoneRow(agencyId, n, agentIds));
        case 'bland': return (await listBlandPhoneNumbers(apiKey)).map((n) => blandPhoneRow(agencyId, n, agentIds));
        default: return null;
    }
}

// POST /api/phone-numbers/sync - Match our phone numbers to every connected provider workspace
export const POST = withErrorHandling(async (_request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!isAgencyAdmin(user)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const supabase = createServiceClient();
    const agencyId = user.agency.id;
    const workspaces = await listWorkspaces(supabase, agencyId);
    if (workspaces.length === 0) {
        return NextResponse.json({ error: 'No API keys configured' }, { status: 400 });
    }

    const { data: agents, error: agentsError } = await supabase
        .from('agents')
        .select('id, external_id')
        .eq('agency_id', agencyId);
    // An empty lookup would clear every number's assignment
    if (agentsError) {
        console.error('Error loading agents for phone sync:', agentsError.code);
        return NextResponse.json({ error: 'Could not sync phone numbers. Please try again.' }, { status: 500 });
    }
    const agentIds = new Map((agents ?? []).map((a) => [a.external_id as string, a.id as string]));

    const listed = new ListedNumbers();
    const failed = new Set<string>();
    let synced = 0;
    let updated = 0;

    for (const workspace of workspaces) {
        const { provider } = workspace;
        try {
            const rows = await listRows(workspace, agencyId, agentIds);
            if (!rows) continue;
            listed.add(provider, rows);
            const { saved, added, errors } = await upsertAgencyPhoneNumbers(supabase, agencyId, rows);
            synced += added;
            updated += saved - added;
            if (errors.length > 0) console.error(`Phone sync: could not save some ${provider} numbers:`, errors.join(','));
        } catch (error) {
            listed.fail(provider);
            failed.add(PROVIDER_LABELS[provider]);
            console.error(`Error syncing ${provider} phone numbers:`, error instanceof Error ? error.message : 'Unknown error');
        }
    }

    const removed = await listed.handleReleased(supabase, agencyId, workspaces);
    return NextResponse.json({ success: true, synced, updated, removed: removed.length, failedProviders: [...failed] });
});
