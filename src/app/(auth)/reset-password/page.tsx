'use client';

import { useState, useRef, useEffect, Suspense } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Loader2, Lock, CheckCircle } from 'lucide-react';

function ResetPasswordContent() {
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState(false);
    const redirectTimerRef = useRef<NodeJS.Timeout | null>(null);

    useEffect(() => {
        return () => {
            if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
        };
    }, []);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);

        if (password !== confirmPassword) {
            setError('Passwords do not match');
            setLoading(false);
            return;
        }

        if (password.length < 8) {
            setError('Password must be at least 8 characters');
            setLoading(false);
            return;
        }

        try {
            const supabase = createClient();

            const { error } = await supabase.auth.updateUser({
                password: password,
            });

            if (error) {
                // Map Supabase errors to user-friendly messages
                if (error.message?.includes('JWT expired') || error.message?.includes('session missing') || error.message?.includes('Session not found')) {
                    setError('Your reset link has expired. Please request a new one.');
                } else {
                    setError('Unable to update password. Please try again or request a new reset link.');
                }
            } else {
                setSuccess(true);
                redirectTimerRef.current = setTimeout(() => {
                    // The emailed link signed them in already; a full load picks the right home for them
                    window.location.href = '/';
                }, 3000);
            }
        } catch {
            setError('An unexpected error occurred');
        } finally {
            setLoading(false);
        }
    };

    if (success) {
        return (
            <Card className="w-full max-w-md text-center">
                <CardContent className="pt-6">
                    <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-6">
                        <CheckCircle className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <h1 className="text-2xl font-bold tracking-tight">Password Updated!</h1>
                    <p className="text-muted-foreground mt-2">
                        Your password has been successfully reset. Taking you to your account...
                    </p>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-6">
                    <Lock className="h-6 w-6 text-muted-foreground" />
                </div>
                <h1 className="text-2xl font-bold tracking-tight">Set New Password</h1>
                <p className="text-muted-foreground mt-1">
                    Enter your new password below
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
                        <Label htmlFor="password">New Password</Label>
                        <Input
                            id="password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            required
                            minLength={8}
                        />
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="confirmPassword">Confirm Password</Label>
                        <Input
                            id="confirmPassword"
                            type="password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            required
                            minLength={8}
                        />
                    </div>

                    <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Updating...
                            </>
                        ) : (
                            'Update Password'
                        )}
                    </Button>
                </form>
            </CardContent>
        </Card>
    );
}

export default function ResetPasswordPage() {
    return (
        <Suspense fallback={
            <Card className="w-full max-w-md text-center animate-pulse">
                <CardHeader>
                    <div className="mx-auto w-12 h-12 bg-muted rounded-full mb-6" />
                    <div className="h-7 bg-muted rounded w-48 mx-auto" />
                </CardHeader>
            </Card>
        }>
            <ResetPasswordContent />
        </Suspense>
    );
}
