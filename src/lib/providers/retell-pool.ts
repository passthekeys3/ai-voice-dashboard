/**
 * Pool of pre-made Retell workspaces.
 *
 * Retell has no API for creating workspaces, so the platform admin makes a few by hand and
 * pastes in their keys. Customers whose calls run on our account each get one of their own,
 * and pay per minute for it (key source "platform").
 */

import { createHash } from 'crypto';
import { createServiceClient } from '@/lib/supabase/server';
import { decrypt, encrypt, isEncrypted } from '@/lib/crypto';
import { getStripe } from '@/lib/stripe';
import { platformAdminEmails } from '@/lib/admin';
import { sendEmail } from '@/lib/email/send';
import { workspacePoolEmail } from '@/lib/email/templates';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { listRetellAgentSummaries, listRetellPhoneNumbers } from '@/lib/providers/retell';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ENDED_STATUSES = ['canceled', 'unpaid', 'incomplete_expired', 'paused'];

/** Outcome of asking for a workspace; `reason` is written for the platform admin. */
export type WorkspaceResult = { assigned: true; isNew: boolean } | { assigned: false; reason: string };

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Unknown error');

/** Keys of the workspaces assigned to these agencies, by agency id. */
export async function getPoolKeys(agencyIds: string[]): Promise<Map<string, string>> {
    const keys = new Map<string, string>();
    if (agencyIds.length === 0) return keys;

    // Service client: nobody signed in may read this table
    const { data, error } = await createServiceClient()
        .from('retell_workspaces')
        .select('agency_id, encrypted_key')
        .eq('status', 'assigned')
        .in('agency_id', agencyIds);
    if (error) console.error('Retell workspace lookup failed:', error.code);

    for (const row of data ?? []) {
        try {
            const key = decrypt(row.encrypted_key);
            if (key) keys.set(row.agency_id, key);
        } catch (err) {
            console.error(`Retell workspace key for agency ${row.agency_id} cannot be decrypted:`, errorText(err));
        }
    }
    return keys;
}

export async function getPoolKey(agencyId: string): Promise<string | null> {
    return (await getPoolKeys([agencyId])).get(agencyId) ?? null;
}

/** Email the platform admins, at most once a day per topic. */
async function alertAdmins(topic: string, subject: string, lines: string[]): Promise<void> {
    const to = platformAdminEmails();
    if (to.length === 0) {
        console.error(`ADMIN_EMAILS is not set, so nobody was told: ${subject}`);
        return;
    }
    const { allowed } = await checkSharedRateLimit(`workspace-alert:${topic}`, { maxRequests: 1, windowMs: ONE_DAY_MS });
    if (allowed) await sendEmail({ to, ...workspacePoolEmail(subject, lines) });
}

/** Minutes are only billed if the subscription carries the per-minute price. */
async function billsPerMinute(subscriptionId: string): Promise<boolean> {
    const subscription = await getStripe().subscriptions.retrieve(subscriptionId);
    return subscription.items.data.some((item) => item.price.recurring?.usage_type === 'metered');
}

/**
 * Make sure a paying customer has a workspace, assigning the next one if needed.
 *
 * Runs by itself for managed customers. `manual` is an admin choosing a self-service
 * customer. Never assigns one to a customer whose minutes we could not bill.
 */
export async function ensureWorkspace(agencyId: string, { manual = false } = {}): Promise<WorkspaceResult> {
    const supabase = createServiceClient();
    const refuse = (reason: string): WorkspaceResult => ({ assigned: false, reason });

    const { data: agency, error } = await supabase
        .from('agencies')
        .select('name, plan_type, subscription_status, subscription_id, stripe_customer_id, retell_api_key')
        .eq('id', agencyId)
        .maybeSingle();
    if (error) throw new Error(`Agency lookup failed: ${error.code}`);
    if (!agency) return refuse('Customer not found.');

    if (!manual && agency.plan_type !== 'managed') return refuse('Not on a managed plan.');
    if (agency.subscription_status !== 'active') return refuse('They have no active paid subscription.');

    const { data: current, error: currentError } = await supabase
        .from('retell_workspaces')
        .select('id')
        .eq('agency_id', agencyId)
        .eq('status', 'assigned')
        .maybeSingle();
    if (currentError) throw new Error(`Workspace lookup failed: ${currentError.code}`);
    if (current) return { assigned: true, isNew: false };

    if (agency.retell_api_key) {
        const reason = 'They have their own Retell key saved, so their calls run on their own Retell account. Remove it in their Settings first.';
        if (!manual) await alertAdmins(`own-key:${agencyId}`, `${agency.name} still uses its own Retell key`, [reason]);
        return refuse(reason);
    }

    if (!agency.stripe_customer_id || !agency.subscription_id || !(await billsPerMinute(agency.subscription_id))) {
        const reason = 'Their Stripe subscription has no per-minute price, so their minutes would not be billed. Add it in Stripe first.';
        if (!manual) await alertAdmins(`unbilled:${agencyId}`, `${agency.name} cannot be given a Retell workspace`, [reason]);
        return refuse(reason);
    }

    const { data: rows, error: assignError } = await supabase.rpc('assign_retell_workspace', { p_agency_id: agencyId });
    if (assignError) throw new Error(`Workspace assignment failed: ${assignError.code}`);
    const assigned = (rows as { workspace_id: string; is_new: boolean }[] | null)?.[0];

    if (!assigned) {
        await alertAdmins(`empty:${agencyId}`, `${agency.name} is waiting for a Retell workspace`, [
            'There are none left, so this customer cannot create agents yet.',
            'Make a new workspace in Retell and add its key. It goes to them straight away.',
        ]);
        return refuse('No workspaces are left. Add one and it goes to them automatically.');
    }

    if (assigned.is_new) {
        // The assignment is done; a failed email must not make it look otherwise
        try {
            const { data: workspace } = await supabase.from('retell_workspaces').select('label').eq('id', assigned.workspace_id).maybeSingle();
            const { count } = await supabase
                .from('retell_workspaces')
                .select('id', { count: 'exact', head: true })
                .eq('status', 'available');
            await alertAdmins(`assigned:${assigned.workspace_id}`, `${agency.name} was given a Retell workspace`, [
                `Workspace: ${workspace?.label ?? assigned.workspace_id}.`,
                'Do this now in that workspace: add credits, turn on auto recharge, and buy their phone number. Calls stop when credits reach $0.',
                count === null ? 'Check how many workspaces are left.'
                    : count <= 2 ? `Only ${count} left. Please add more.`
                        : `${count} left.`,
            ]);
        } catch (err) {
            console.error(`Workspace assigned to agency ${agencyId}, but the admin email failed:`, errorText(err));
        }
    }
    return { assigned: true, isNew: assigned.is_new };
}

/** After a subscription change: give a workspace to a new managed customer, or flag one left behind. */
export async function syncWorkspaceWithSubscription(agencyId: string): Promise<void> {
    const { data: agency, error } = await createServiceClient()
        .from('agencies')
        .select('name, subscription_status')
        .eq('id', agencyId)
        .maybeSingle();
    if (error) throw new Error(`Agency lookup failed: ${error.code}`);
    if (!agency) return;

    if (!ENDED_STATUSES.includes(agency.subscription_status)) {
        await ensureWorkspace(agencyId);
        return;
    }
    if (await getPoolKey(agencyId)) {
        await alertAdmins(`ended:${agencyId}`, `${agency.name} stopped paying but still has a Retell workspace`, [
            `Their subscription is ${agency.subscription_status}. Calls and phone numbers in that workspace still cost you money.`,
            'If they are not coming back, release the numbers and turn off auto recharge in Retell, then retire the workspace.',
        ]);
    }
}

/** Give workspaces to managed customers who are waiting for one. Returns how many got one. */
export async function assignToWaitingCustomers(): Promise<number> {
    const { data, error } = await createServiceClient()
        .from('agencies')
        .select('id')
        .eq('plan_type', 'managed')
        .eq('subscription_status', 'active')
        .order('created_at');
    if (error) throw new Error(`Agency lookup failed: ${error.code}`);

    let assigned = 0;
    for (const { id } of data ?? []) {
        try {
            const result = await ensureWorkspace(id);
            if (result.assigned && result.isNew) assigned++;
        } catch (err) {
            console.error(`Could not assign a workspace to agency ${id}:`, errorText(err));
        }
    }
    return assigned;
}

/** Check a new workspace's key with Retell and store it encrypted. Returns an error message, or null. */
export async function addWorkspace(label: string, apiKey: string): Promise<string | null> {
    let agents: number, numbers: number;
    try {
        [agents, numbers] = await Promise.all([
            listRetellAgentSummaries(apiKey).then((list) => list.length),
            listRetellPhoneNumbers(apiKey).then((list) => list.length),
        ]);
    } catch (err) {
        console.error('Retell rejected a new workspace key:', errorText(err));
        return 'Retell did not accept this key. Check that you copied all of it and that it has full access.';
    }
    // Whatever is in the workspace would show up in the next customer's account
    if (agents > 0 || numbers > 0) {
        return `This workspace is not empty (${agents} agents, ${numbers} phone numbers). Use a new one, or delete them in Retell first.`;
    }

    const encrypted = encrypt(apiKey);
    if (!encrypted || !isEncrypted(encrypted)) return 'The key was not saved because encryption is not set up on the server.';

    const { error } = await createServiceClient().from('retell_workspaces').insert({
        label,
        encrypted_key: encrypted,
        key_hash: createHash('sha256').update(apiKey).digest('hex'),
        last4: apiKey.slice(-4),
    });
    if (error?.code === '23505') return 'This key was already added.';
    if (error) throw new Error(`Could not save the workspace: ${error.code}`);
    return null;
}
