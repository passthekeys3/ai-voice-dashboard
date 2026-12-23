'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ProviderKeySteps } from '@/components/dashboard/ProviderKeySteps';
import { CONNECTABLE_PROVIDERS } from '@/lib/constants/config';
import { connectProvider } from '@/lib/providers/connect';
import { KEY_HELP } from '@/lib/providers/key-help';
import type { VoiceProvider } from '@/types';

interface ConnectProviderDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    agentName: string;
    /** The key works. Finish creating the agent; the dialog stays open until this settles. */
    onConnected: (provider: VoiceProvider) => Promise<void>;
}

/** Shown when someone saves their first agent: only now do they need a voice account. */
export function ConnectProviderDialog({ open, onOpenChange, agentName, onConnected }: ConnectProviderDialogProps) {
    const [provider, setProvider] = useState<VoiceProvider>('retell');
    const [apiKey, setApiKey] = useState('');
    const [status, setStatus] = useState<'idle' | 'checking' | 'creating'>('idle');
    const [error, setError] = useState<string | null>(null);
    const busy = status !== 'idle';

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!apiKey.trim() || busy) return;
        setError(null);
        setStatus('checking');
        try {
            await connectProvider(provider, apiKey);
            setApiKey('');
            setStatus('creating');
            await onConnected(provider);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
        } finally {
            setStatus('idle');
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next: boolean) => { if (!busy) onOpenChange(next); }}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>Connect a voice account</DialogTitle>
                    <DialogDescription>
                        {agentName} needs a voice account to take calls. You pay that provider directly for minutes. Your draft is saved in this browser.
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="space-y-4">
                    <Tabs value={provider} onValueChange={(v: string) => { setProvider(v as VoiceProvider); setApiKey(''); setError(null); }}>
                        <TabsList className="grid w-full grid-cols-3">
                            {CONNECTABLE_PROVIDERS.map((p) => (
                                <TabsTrigger key={p} value={p} disabled={busy}>{KEY_HELP[p].label}</TabsTrigger>
                            ))}
                        </TabsList>
                    </Tabs>

                    {provider === 'retell' && (
                        <p className="text-sm">New to this? Start with Retell.</p>
                    )}
                    <ProviderKeySteps provider={provider} />

                    <div className="space-y-2">
                        <Label htmlFor="connect-key">{KEY_HELP[provider].label} API key</Label>
                        <Input
                            id="connect-key"
                            type="password"
                            autoComplete="off"
                            placeholder={KEY_HELP[provider].placeholder}
                            value={apiKey}
                            onChange={(e) => setApiKey(e.target.value)}
                            disabled={busy}
                        />
                        <p className="text-xs text-muted-foreground">We encrypt it before storing it.</p>
                    </div>

                    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

                    <Button type="submit" className="w-full" disabled={busy || !apiKey.trim()}>
                        {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                        {status === 'checking' ? 'Checking your key...' : status === 'creating' ? 'Creating your agent...' : 'Connect and create agent'}
                    </Button>
                </form>
            </DialogContent>
        </Dialog>
    );
}
