'use client';

import { useState } from 'react';
import { Bot, Loader2 } from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { LocalTime } from '@/components/ui/local-time';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/error-text';

export interface ConnectedAssistant {
    id: string;
    name: string;
    connectedAt: string;
}

interface ConnectedAssistantsProps {
    /** Null when the list could not be loaded */
    initial: ConnectedAssistant[] | null;
    serverUrl: string;
}

export function ConnectedAssistants({ initial, serverUrl }: ConnectedAssistantsProps) {
    const [assistants, setAssistants] = useState(initial);
    const [confirming, setConfirming] = useState<ConnectedAssistant | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);

    const disconnect = async (assistant: ConnectedAssistant) => {
        setBusyId(assistant.id);
        try {
            const response = await fetch(`/api/assistants/${assistant.id}`, { method: 'DELETE' });
            if (!response.ok) throw new Error(errorText(await response.json().catch(() => null), 'Could not disconnect. Please try again.'));
            setAssistants((list) => list?.filter((a) => a.id !== assistant.id) ?? null);
            toast.success(`${assistant.name} disconnected`);
        } catch (err) {
            toast.error((err instanceof Error && err.message) || 'Could not disconnect. Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Bot className="h-5 w-5" />
                    AI Assistants
                </CardTitle>
                <CardDescription>
                    Assistants you&apos;ve connected to your login. Teammates manage their own.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                {assistants === null ? (
                    <p className="text-sm text-muted-foreground">Couldn&apos;t load your assistants. Refresh the page to try again.</p>
                ) : assistants.length === 0 ? (
                    <p className="text-sm text-muted-foreground">None connected yet.</p>
                ) : (
                    <ul className="divide-y divide-border">
                        {assistants.map((assistant) => (
                            <li key={assistant.id} className="flex items-center justify-between gap-4 py-3 first:pt-0">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium truncate"><bdi>{assistant.name}</bdi></p>
                                    <p className="text-xs text-muted-foreground">
                                        Connected <LocalTime iso={assistant.connectedAt} dateOnly />
                                    </p>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={busyId !== null}
                                    onClick={() => setConfirming(assistant)}
                                    aria-label={`Disconnect ${assistant.name}`}
                                >
                                    {busyId === assistant.id && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                    Disconnect
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
                <p className="text-xs text-muted-foreground">
                    To connect Claude, ChatGPT or another assistant, add this address there:{' '}
                    <code className="break-all text-foreground">{serverUrl}</code>.{' '}
                    <a href="https://buildvoiceai.com/help/ai-assistants" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        See how
                    </a>
                </p>
            </CardContent>

            <AlertDialog open={confirming !== null} onOpenChange={(open: boolean) => { if (!open) setConfirming(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Disconnect {confirming?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            It loses access to BuildVoiceAI. Anything it already created stays. You can connect it again later.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => { if (confirming) disconnect(confirming); }}>
                            Disconnect
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Card>
    );
}
