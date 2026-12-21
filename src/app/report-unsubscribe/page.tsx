import type { Metadata } from 'next';
import { createServiceClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validation';
import { verifyUnsubscribeToken } from '@/lib/reports/unsubscribe';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const metadata: Metadata = {
    title: 'Unsubscribe',
    robots: { index: false, follow: false },
};

function Shell({ children }: { children: React.ReactNode }) {
    return (
        <main className="min-h-screen flex items-center justify-center bg-background px-4">
            <Card className="w-full max-w-md text-center">{children}</Card>
        </main>
    );
}

export default async function ReportUnsubscribePage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
    const sp = await searchParams;
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

    if (one(sp.done) === '1') {
        return (
            <Shell>
                <CardHeader>
                    <CardTitle>You&rsquo;re unsubscribed</CardTitle>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-muted-foreground">You won&rsquo;t get monthly reports anymore.</p>
                </CardContent>
            </Shell>
        );
    }

    const clientId = one(sp.c);
    const email = one(sp.e).trim().toLowerCase();
    const token = one(sp.t);

    const valid = isValidUuid(clientId) && email !== '' && verifyUnsubscribeToken(clientId, email, token);
    let clientName = '';
    let agencyName = '';
    if (valid) {
        const supabase = createServiceClient();
        const { data: client } = await supabase
            .from('clients')
            .select('name, agencies(name, branding)')
            .eq('id', clientId)
            .maybeSingle();
        const agency = Array.isArray(client?.agencies) ? client?.agencies[0] : client?.agencies;
        clientName = client?.name ?? '';
        agencyName = agency?.branding?.company_name || agency?.name || '';
    }

    if (!valid || !clientName) {
        return (
            <Shell>
                <CardContent className="pt-6">
                    <p className="text-sm text-muted-foreground">This link is invalid or has expired.</p>
                </CardContent>
            </Shell>
        );
    }

    const action = `/api/reports/unsubscribe?c=${encodeURIComponent(clientId)}&e=${encodeURIComponent(email)}&t=${encodeURIComponent(token)}`;

    return (
        <Shell>
            <CardHeader>
                <CardTitle className="text-lg font-semibold">
                    Stop monthly call reports for {clientName}{agencyName ? ` from ${agencyName}` : ''}?
                </CardTitle>
            </CardHeader>
            <CardContent>
                <form action={action} method="POST">
                    <input type="hidden" name="source" value="page" />
                    <Button type="submit">Unsubscribe</Button>
                </form>
            </CardContent>
        </Shell>
    );
}
