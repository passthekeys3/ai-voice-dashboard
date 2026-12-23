'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { errorText } from '@/lib/error-text';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Loader2, ArrowLeft, Mail, CheckCircle } from 'lucide-react';

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState(false);

    useEffect(() => {
        // Sent here by /confirm. Read after the first render, since only the browser knows it.
        if (new URLSearchParams(window.location.search).get('error') === 'invalid_link') {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setError('That link has expired or was already used. Enter your email to get a new one.');
        }
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);

        try {
            const response = await fetch('/api/auth/forgot-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email }),
            });
            if (response.ok) setSent(true);
            else setError(errorText(await response.json(), 'Could not send the email. Please try again.'));
        } catch {
            setError('An unexpected error occurred');
        } finally {
            setLoading(false);
        }
    };

    if (sent) {
        return (
            <Card className="w-full max-w-md text-center">
                <CardContent className="pt-6">
                    <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-6">
                        <CheckCircle className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <h1 className="text-2xl font-bold tracking-tight">Check Your Email</h1>
                    <p className="text-muted-foreground mt-2">
                        If <strong>{email}</strong> has an account, we&apos;ve sent it a password reset link.
                    </p>
                    <p className="text-sm text-muted-foreground mt-6">
                        Click the link in the email to reset your password.
                        If you don&apos;t see it, check your spam folder.
                    </p>
                    <Button variant="outline" className="w-full mt-6" asChild>
                        <Link href="/login">
                            <ArrowLeft className="h-4 w-4 mr-2" />
                            Back to Login
                        </Link>
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-6">
                    <Mail className="h-6 w-6 text-muted-foreground" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight">Reset Password</h1>
                <p className="text-muted-foreground mt-1">
                    Enter your email and we&apos;ll send you a reset link
                </p>
            </CardHeader>

            <CardContent>
                <form onSubmit={handleSubmit} className="space-y-5">
                    {error && (
                        <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950 rounded-md">
                            {error}
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label htmlFor="email">Email</Label>
                        <Input
                            id="email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            required
                        />
                    </div>

                    <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Sending...
                            </>
                        ) : (
                            'Send Reset Link'
                        )}
                    </Button>

                    <Button variant="ghost" className="w-full" asChild>
                        <Link href="/login">
                            <ArrowLeft className="h-4 w-4 mr-2" />
                            Back to Login
                        </Link>
                    </Button>
                </form>
            </CardContent>
        </Card>
    );
}
