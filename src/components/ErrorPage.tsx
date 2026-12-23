'use client';

import { useEffect } from 'react';
import { AlertCircle, RefreshCw, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface ErrorPageProps {
    error: Error & { digest?: string };
    reset: () => void;
}

/** What each section's error.tsx shows. `where` names the section in the logs. */
export function ErrorPage({ error, reset, where, home, homeLabel = 'Go Home', showId = true }: ErrorPageProps & {
    where: string;
    home: string;
    homeLabel?: string;
    showId?: boolean;
}) {
    useEffect(() => {
        console.error(`${where} error:`, error);
        import('@/lib/sentry-browser').then(Sentry => {
            Sentry.captureException(error);
        }).catch(() => {
            // Sentry not available, error already logged to console
        });
    }, [error, where]);

    return (
        <div className="flex items-center justify-center min-h-[400px] p-6">
            <Card className="max-w-md w-full">
                <CardHeader className="text-center">
                    <div className="mx-auto mb-4 p-3 rounded-full bg-red-50 dark:bg-red-950 w-fit">
                        <AlertCircle className="h-8 w-8 text-red-600 dark:text-red-400" />
                    </div>
                    <CardTitle>Something went wrong</CardTitle>
                    <CardDescription>
                        An unexpected error occurred. Please try again.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {showId && error.digest && (
                        <p className="text-xs text-center text-muted-foreground">
                            Error ID: {error.digest}
                        </p>
                    )}
                    <div className="flex gap-3 justify-center">
                        <Button variant="outline" onClick={reset}>
                            <RefreshCw className="h-4 w-4 mr-2" />
                            Try Again
                        </Button>
                        <Button onClick={() => window.location.href = home}>
                            <Home className="h-4 w-4 mr-2" />
                            {homeLabel}
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
