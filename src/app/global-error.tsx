'use client';

import { useEffect } from 'react';

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error('Global error:', error);
        // Report to Sentry for monitoring
        import('@/lib/sentry-browser').then(Sentry => {
            Sentry.captureException(error);
        }).catch(() => {
            // Sentry not available, error already logged to console
        });
    }, [error]);

    return (
        <html lang="en">
            <body>
                <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: '100vh',
                    fontFamily: 'system-ui, sans-serif',
                    padding: '2rem',
                }}>
                    <h2 style={{ marginBottom: '1rem' }}>Something went wrong</h2>
                    <p style={{ color: '#666', marginBottom: '1.5rem' }}>
                        An unexpected error occurred. Please try again or contact support if the problem persists.
                    </p>
                    <button
                        onClick={reset}
                        style={{
                            padding: '0.75rem 1.5rem',
                            backgroundColor: '#000',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '0.5rem',
                            cursor: 'pointer',
                            fontSize: '0.875rem',
                        }}
                    >
                        Try again
                    </button>
                </div>
            </body>
        </html>
    );
}
