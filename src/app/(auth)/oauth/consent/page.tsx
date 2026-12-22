import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ConsentForm } from '@/components/auth/ConsentForm';
import { getOwnAccount } from '@/lib/assistants/account';
import { appName, describeDestination, isAuthorizationId } from '@/lib/assistants/consent';
import { isAgencyAdmin } from '@/lib/auth';
import { createAuthClient } from '@/lib/supabase/server';

export const metadata: Metadata = { title: 'Connect an AI assistant' };

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            </CardHeader>
            <CardContent className="text-center text-sm text-muted-foreground">{children}</CardContent>
        </Card>
    );
}

const Expired = () => (
    <Notice title="This request has expired">
        Go back to your AI assistant and connect BuildVoiceAI again. Each request works once and only for a few minutes.
    </Notice>
);

/** Supabase's OAuth server sends people here to approve or decline an AI assistant. */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[] }> }) {
    const { authorization_id: id } = await searchParams;
    if (!isAuthorizationId(id)) return <Expired />;

    const supabase = await createAuthClient();
    const account = await getOwnAccount(supabase);
    if (account === 'signed_out') redirect(`/login?redirect=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`);
    if (account === 'no_profile') redirect('/complete-signup');

    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
    if (error || !data) {
        if (error?.status && error.status >= 400 && error.status < 500 && error.status !== 429) return <Expired />;
        console.error('Assistant request lookup failed:', error?.code ?? error?.status ?? 'no response');
        return <Notice title="Something went wrong">We couldn&apos;t load this request. Refresh the page to try again.</Notice>;
    }

    if (!('authorization_id' in data)) {
        // Approved before, so Supabase goes straight back to the assistant
        if (!describeDestination(data.redirect_url)) return <Expired />;
        redirect(data.redirect_url);
    }

    const destination = describeDestination(data.redirect_uri);
    if (!destination) return <Expired />;

    return (
        <ConsentForm
            authorizationId={id}
            name={appName(data.client.name)}
            destination={destination}
            email={account.email}
            agencyName={account.agency.name}
            canApprove={isAgencyAdmin(account)}
        />
    );
}
