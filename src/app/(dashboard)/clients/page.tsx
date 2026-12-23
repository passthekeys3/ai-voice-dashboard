import type { Metadata } from 'next';

import { requireAgencyAdmin } from '@/lib/auth';
import { countExtraClients, getClientAllowance } from '@/lib/billing/extra-clients';
import { createClient } from '@/lib/supabase/server';
import { Header } from '@/components/dashboard/Header';
import { CreateClientDialog } from '@/components/dashboard/CreateClientDialog';
import { Card, CardContent } from '@/components/ui/card';
import { FilterableClientGrid } from '@/components/dashboard/FilterableClientGrid';

export const metadata: Metadata = { title: 'Clients' };

export default async function ClientsPage() {
    const user = await requireAgencyAdmin();
    const supabase = await createClient();

    // Fetch clients with embedded agent providers + call counts for card summaries
    const { data: clients, error } = await supabase
        .from('clients')
        .select('id, name, email, is_active, created_at, agents(id, provider), calls(count)')
        .eq('agency_id', user.agency.id)
        .order('created_at', { ascending: false });
    if (error) console.error('Failed to load clients:', error.code);

    const allowance = getClientAllowance(user.agency);
    const clientCount = clients?.length ?? 0;
    const extra = allowance ? countExtraClients(clientCount, allowance.included) : 0;

    return (
        <div className="flex flex-col h-full">
            <Header
                userName={user.profile.full_name}
                userEmail={user.email}
                userAvatar={user.profile.avatar_url}
            />

            <div className="flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-lg font-semibold">Clients</h1>
                        {allowance && clientCount > 0 && (
                            <p className="text-sm text-muted-foreground">
                                {extra > 0 && allowance.extraPrice !== null
                                    ? `${clientCount} clients: ${allowance.included} in your plan, ${extra} extra at $${allowance.extraPrice} a month each`
                                    : `${clientCount} ${clientCount === 1 ? 'client' : 'clients'}. Your plan includes ${allowance.included}.`}
                            </p>
                        )}
                    </div>
                    <CreateClientDialog clientCount={clientCount} allowance={allowance} />
                </div>
                {error ? (
                    <Card className="border-dashed">
                        <CardContent className="py-12 text-center">
                            <h3 className="font-medium">We couldn&apos;t load your clients</h3>
                            <p className="mt-1 text-sm text-muted-foreground">Nothing has been lost. Refresh the page to try again.</p>
                        </CardContent>
                    </Card>
                ) : (
                    <FilterableClientGrid clients={clients || []} />
                )}
            </div>
        </div>
    );
}
