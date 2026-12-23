'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { errorText } from '@/lib/error-text';

interface Props {
    link: { a: 'confirm' | 'cancel'; u: string; i: string; t: string } | null;
    email: string;
}

export function ConfirmEmailChange({ link, email }: Props) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [done, setDone] = useState(false);
    const cancelling = link?.a === 'cancel';

    const submit = async () => {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch('/api/auth/change-email/confirm', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(link),
            });
            const data = await res.json().catch(() => null);
            if (res.ok) setDone(true);
            else setError(errorText(data, 'Something went wrong. Please try again.'));
        } catch {
            setError('Something went wrong. Please try again.');
        } finally {
            setBusy(false);
        }
    };

    const [title, text] = !link
        ? ['This link no longer works', 'It has expired, was already used, or was replaced by a newer one. You can ask for a new one in your account settings.']
        : done && cancelling
            ? ['The change was stopped', 'Your login email stays the same. If you didn’t ask for the change, reset your password now.']
            : done
                ? ['Your login email is changed', `From now on, sign in with ${email}. Your password is the same.`]
                : cancelling
                    ? ['Stop this change?', 'Your login email will stay as it is.']
                    : ['Confirm your new login email', `You’ll sign in with ${email} from now on. Your password stays the same.`];

    return (
        <>
            <CardHeader>
                <CardTitle className="text-lg font-semibold">{title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground break-words">{text}</p>
                {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
                {link && !done && (
                    <Button onClick={submit} disabled={busy}>
                        {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {cancelling ? 'Stop the change' : 'Confirm'}
                    </Button>
                )}
                {(done || !link) && (
                    <Button asChild>
                        {done && cancelling
                            ? <Link href="/forgot-password">Reset password</Link>
                            : <Link href="/">Continue</Link>}
                    </Button>
                )}
            </CardContent>
        </>
    );
}
