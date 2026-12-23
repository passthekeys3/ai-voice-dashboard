'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AtSign, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/error-text';

interface Props {
    email: string;
    pending: string | null;
    usesGoogle: boolean;
    /** Platform admin access follows the email address */
    isPlatformAdmin?: boolean;
}

export function LoginEmailCard({ email, pending: initialPending, usesGoogle, isPlatformAdmin }: Props) {
    const [pending, setPending] = useState(initialPending);
    const [newEmail, setNewEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const send = async (method: 'POST' | 'DELETE', body?: object) => {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch('/api/auth/change-email', {
                method,
                headers: { 'Content-Type': 'application/json' },
                ...(body ? { body: JSON.stringify(body) } : {}),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok) {
                setError(errorText(data, 'Something went wrong. Please try again.'));
                return;
            }
            setPending(data.pending);
            setPassword('');
            setNewEmail('');
            if (method === 'DELETE') toast.success('Your login email stays the same');
        } catch {
            setError('Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <AtSign className="h-5 w-5" />
                    Login email
                </CardTitle>
                <CardDescription>
                    You sign in with <strong className="font-medium text-foreground break-all">{email}</strong>
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
                {pending ? (
                    <>
                        <p className="text-sm" role="status">
                            We sent a link to <strong className="font-medium break-all">{pending}</strong>. Open it within 24 hours to finish. Until then, nothing changes.
                        </p>
                        <Button variant="outline" disabled={busy} onClick={() => send('DELETE')}>
                            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Cancel this change
                        </Button>
                    </>
                ) : (
                    <form
                        className="space-y-4 max-w-md"
                        onSubmit={(e) => {
                            e.preventDefault();
                            void send('POST', { email: newEmail, password });
                        }}
                    >
                        {usesGoogle && (
                            <p className="text-sm text-muted-foreground">
                                You need a password for this. If you&apos;ve only signed in with Google, <Link href="/forgot-password" className="text-primary underline">set one first</Link>. Google sign-in keeps working after the change.
                            </p>
                        )}
                        {isPlatformAdmin && (
                            <p className="text-sm text-amber-700 dark:text-amber-400">
                                Your admin access follows this address. Add the new one to ADMIN_EMAILS in Vercel and redeploy before you change it, or you&apos;ll lose the admin pages.
                            </p>
                        )}
                        <div className="space-y-2">
                            <Label htmlFor="new-login-email">New email</Label>
                            <Input id="new-login-email" type="email" autoComplete="off" required maxLength={254} value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="login-email-password">Current password</Label>
                            <Input id="login-email-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                        </div>
                        <Button type="submit" disabled={busy || !newEmail || !password}>
                            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Send confirmation link
                        </Button>
                    </form>
                )}
            </CardContent>
        </Card>
    );
}
