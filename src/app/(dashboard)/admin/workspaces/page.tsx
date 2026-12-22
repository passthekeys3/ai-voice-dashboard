import { requireAuth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { isPlatformAdmin } from '@/lib/admin';
import { createServiceClient } from '@/lib/supabase/server';
import { RetellWorkspaces, type Workspace } from '@/components/admin/RetellWorkspaces';

export const metadata = {
    title: 'Retell Workspaces | Admin',
};

export default async function AdminWorkspacesPage() {
    const user = await requireAuth();
    if (!isPlatformAdmin(user.email)) {
        redirect('/');
    }

    const supabase = createServiceClient();
    const [workspaces, agencies] = await Promise.all([
        // Never select encrypted_key here: these rows are sent to the browser
        supabase
            .from('retell_workspaces')
            .select('id, label, last4, status, agency_id, assigned_at')
            .order('created_at'),
        supabase.from('agencies').select('id, name, plan_type, subscription_status').order('name'),
    ]);
    if (workspaces.error || agencies.error) {
        console.error('[ADMIN] Failed to load workspaces:', workspaces.error?.code ?? agencies.error?.code);
    }

    return (
        <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
            <h1 className="text-2xl font-bold">Admin: Retell Workspaces</h1>
            {workspaces.error || agencies.error ? (
                <p className="text-sm text-destructive">The workspaces could not be loaded. Reload the page to try again.</p>
            ) : (
                <RetellWorkspaces workspaces={workspaces.data as Workspace[]} agencies={agencies.data} />
            )}
        </div>
    );
}
