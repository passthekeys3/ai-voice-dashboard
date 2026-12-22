import type { Metadata } from 'next';
import { parseLink, resolveLink } from '@/lib/auth/login-email';
import { createServiceClient } from '@/lib/supabase/server';
import { Card } from '@/components/ui/card';
import { ConfirmEmailChange } from './ConfirmEmailChange';

export const metadata: Metadata = {
    title: { absolute: 'Login email' },
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
};

export default async function ConfirmEmailChangePage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
    const link = parseLink(await searchParams);
    // Only looks the request up. The change needs a click, because mail scanners open links.
    const found = link && await resolveLink(createServiceClient(), link);

    return (
        <main className="min-h-screen flex items-center justify-center bg-background px-4">
            <Card className="w-full max-w-md text-center">
                <ConfirmEmailChange
                    link={link && found ? { a: link.action, u: link.userId, i: link.requestId, t: link.token } : null}
                    email={found?.pending.to ?? ''}
                />
            </Card>
        </main>
    );
}
