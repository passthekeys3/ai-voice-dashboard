import { Suspense } from 'react';
import { headers } from 'next/headers';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { isAgencyAddress } from '@/lib/getAgencyFromDomain';
import { LoginForm } from './LoginForm';

export default async function LoginPage() {
    const onAgencyAddress = await isAgencyAddress((await headers()).get('host') || 'localhost');

    return (
        <Suspense fallback={
            <Card className="w-full max-w-md animate-pulse">
                <CardHeader className="text-center space-y-2">
                    <div className="h-7 bg-muted rounded w-48 mx-auto" />
                    <div className="h-4 bg-muted rounded w-64 mx-auto" />
                </CardHeader>
                <CardContent className="space-y-5">
                    <div className="space-y-2">
                        <div className="h-4 bg-muted rounded w-12" />
                        <div className="h-10 bg-muted rounded" />
                    </div>
                    <div className="space-y-2">
                        <div className="h-4 bg-muted rounded w-16" />
                        <div className="h-10 bg-muted rounded" />
                    </div>
                    <div className="h-10 bg-muted rounded" />
                </CardContent>
            </Card>
        }>
            <LoginForm canSignUp={!onAgencyAddress} />
        </Suspense>
    );
}
