'use client';

import { useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { errorText } from '@/lib/error-text';

const CAN = [
    'See your clients, agents, calls and transcripts, campaigns, phone numbers and analytics',
    'Add clients, and draft agents and campaigns for you to turn on',
    'Change an agent’s prompt, greeting or voice. Changes apply to calls right away',
];
const CANNOT = [
    'Place calls or start campaigns',
    'Delete anything',
    'See your provider keys, or change billing or your password',
];

interface ConsentFormProps {
    authorizationId: string;
    name: string;
    destination: string;
    email: string;
    agencyName: string;
    canApprove: boolean;
}

export function ConsentForm({ authorizationId, name, destination, email, agencyName, canApprove }: ConsentFormProps) {
    const [pending, setPending] = useState<'approve' | 'deny' | null>(null);
    const [error, setError] = useState<string | null>(null);

    const decide = async (action: 'approve' | 'deny') => {
        setPending(action);
        setError(null);
        try {
            const response = await fetch('/api/assistants/consent', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ authorization_id: authorizationId, action }),
            });
            const body = await response.json();
            if (!response.ok) throw new Error(errorText(body, 'Something went wrong. Please try again.'));
            // Stay in the loading state while the browser leaves
            window.location.assign(body.redirect_url);
        } catch (err) {
            setError((err instanceof Error && err.message) || 'Something went wrong. Please try again.');
            setPending(null);
        }
    };

    return (
        <Card className="w-full max-w-md">
            <CardHeader className="text-center pb-2">
                <h1 className="text-2xl font-bold tracking-tight break-words">
                    {canApprove ? <>Connect <bdi>{name}</bdi> to BuildVoiceAI?</> : 'You can’t connect this account'}
                </h1>
                <p className="text-sm text-muted-foreground break-words">
                    Signed in as {email} ({agencyName})
                </p>
            </CardHeader>

            <CardContent className="space-y-5">
                {canApprove ? (
                    <>
                        <div className="space-y-2">
                            <h2 className="text-sm font-medium">It will be able to</h2>
                            <ul className="space-y-2 text-sm text-muted-foreground">
                                {CAN.map((line) => (
                                    <li key={line} className="flex gap-2">
                                        <Check className="h-4 w-4 mt-0.5 shrink-0 text-green-600 dark:text-green-400" aria-hidden />
                                        {line}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-sm font-medium">It won’t be able to</h2>
                            <ul className="space-y-2 text-sm text-muted-foreground">
                                {CANNOT.map((line) => (
                                    <li key={line} className="flex gap-2">
                                        <X className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
                                        {line}
                                    </li>
                                ))}
                            </ul>
                        </div>
                        <div className="rounded-md border border-border p-3 text-sm space-y-1">
                            <p className="break-words">
                                Access goes to <span className="font-medium">{destination}</span>
                            </p>
                            <p className="text-muted-foreground">
                                Apps choose their own names. Only approve if you just started this and recognize where it goes.
                            </p>
                        </div>
                    </>
                ) : (
                    <p className="text-sm text-muted-foreground text-center">
                        AI assistants connect to agency accounts, and this is a client login. Ask your agency if you need something from it.
                    </p>
                )}

                {error && (
                    <div role="alert" className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md">
                        {error}
                    </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row gap-3">
                    <Button variant="outline" className="flex-1" disabled={pending !== null} onClick={() => decide('deny')}>
                        {pending === 'deny' && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        {canApprove ? 'Cancel' : 'Go back'}
                    </Button>
                    {canApprove && (
                        <Button className="flex-1" disabled={pending !== null} onClick={() => decide('approve')}>
                            {pending === 'approve' && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                            Approve
                        </Button>
                    )}
                </div>
                {canApprove && (
                    <p className="text-xs text-center text-muted-foreground">You can disconnect it any time in Settings.</p>
                )}
            </CardContent>
        </Card>
    );
}
