'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { RefreshCw, Key, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import type { Agency } from '@/types';
import { errorText } from '@/lib/error-text';

// Values masked by the server look like "...abc1" — they are not real keys
const isMasked = (v?: string | null): boolean => !!v?.startsWith('...');

// For a secret field: if it was masked, init to "" (user types to replace)
const initSecret = (v?: string | null): string => isMasked(v) ? '' : (v || '');

export function ProviderKeysForm({ agency }: { agency: Agency }) {
    const [savingKeys, setSavingKeys] = useState(false);
    const [keysSaved, setKeysSaved] = useState(false);
    const [keysError, setKeysError] = useState<string | null>(null);
    const [syncing, setSyncing] = useState(false);
    const [syncResult, setSyncResult] = useState<string | null>(null);
    // Track which secret fields have an existing value on the server (came as masked "...xxxx")
    // This never changes — it's computed once from the initial agency prop.
    const [hadMasked] = useState(() => ({
        retellApiKey: isMasked(agency.retell_api_key),
        vapiApiKey: isMasked(agency.vapi_api_key),
        vapiPublicKey: isMasked(agency.vapi_public_key),
        blandApiKey: isMasked(agency.bland_api_key),
        elevenlabsApiKey: isMasked(agency.elevenlabs_api_key),
    }));

    const [formData, setFormData] = useState({
        retellApiKey: initSecret(agency.retell_api_key),
        vapiApiKey: initSecret(agency.vapi_api_key),
        vapiPublicKey: initSecret(agency.vapi_public_key),
        blandApiKey: initSecret(agency.bland_api_key),
        elevenlabsApiKey: initSecret(agency.elevenlabs_api_key),
    });

    // Whether a key exists on the server: either user typed a new value or a masked value was present
    const hasKey = (field: keyof typeof hadMasked, formValue: string) => !!formValue || hadMasked[field];

    const handleSaveApiKeys = async () => {
        setSavingKeys(true);
        setKeysSaved(false);
        setKeysError(null);
        setSyncResult(null);
        try {
            // Only include keys that were actually changed.
            // If user typed a new key → send it. If empty and was masked → skip (preserve server value).
            // If empty and no previous value → send null.
            const payload: Record<string, string | null> = {};
            if (formData.retellApiKey) payload.retell_api_key = formData.retellApiKey;
            else if (!hadMasked.retellApiKey) payload.retell_api_key = null;
            if (formData.vapiApiKey) payload.vapi_api_key = formData.vapiApiKey;
            else if (!hadMasked.vapiApiKey) payload.vapi_api_key = null;
            if (formData.vapiPublicKey) payload.vapi_public_key = formData.vapiPublicKey;
            else if (!hadMasked.vapiPublicKey) payload.vapi_public_key = null;
            if (formData.blandApiKey) payload.bland_api_key = formData.blandApiKey;
            else if (!hadMasked.blandApiKey) payload.bland_api_key = null;
            if (formData.elevenlabsApiKey) payload.elevenlabs_api_key = formData.elevenlabsApiKey;
            else if (!hadMasked.elevenlabsApiKey) payload.elevenlabs_api_key = null;

            const response = await fetch('/api/settings', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                const data = await response.json();
                setKeysError(errorText(data, 'Failed to save API keys'));
                return;
            }

            setKeysSaved(true);
            toast.success('API keys saved');
        } catch {
            setKeysError('Failed to save API keys');
        } finally {
            setSavingKeys(false);
        }
    };

    const handleSyncAgents = async () => {
        setSyncing(true);
        setSyncResult(null);
        try {
            const response = await fetch('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'agents' }),
            });

            if (!response.ok) {
                const data = await response.json();
                setSyncResult(`Error: ${errorText(data, 'Sync failed')}`);
                return;
            }

            const data = await response.json();
            const agentCount = data.results?.agents?.synced || data.synced || 0;
            const agentErrors = data.results?.agents?.errors || 0;
            if (agentCount === 0 && agentErrors > 0) {
                const failed = (data.results?.agents?.failedProviders || []).join(', ');
                const failMsg = `Error: Could not reach ${failed || 'your provider'}. Check the API key.`;
                setSyncResult(failMsg);
                toast.error(failMsg);
                return;
            }
            const callCount = data.results?.calls?.synced || 0;
            const callErrors = data.results?.calls?.errors || 0;
            const errorDetails = data.results?.calls?.errorDetails || '';

            let message = `Synced ${agentCount} agent${agentCount !== 1 ? 's' : ''} and ${callCount} call${callCount !== 1 ? 's' : ''}`;
            if (callErrors > 0) {
                message += ` (${callErrors} call error${callErrors !== 1 ? 's' : ''}${errorDetails ? ': ' + errorDetails : ''})`;
            }
            setSyncResult(message);
            toast.success(message);
        } catch {
            setSyncResult('Error: Sync failed unexpectedly');
        } finally {
            setSyncing(false);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Key className="h-5 w-5" />
                    Voice Provider API Keys
                </CardTitle>
                <CardDescription>
                    Connect your Retell, Vapi, or ElevenLabs accounts to sync agents and calls
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <Label htmlFor="retellApiKey">Retell API Key</Label>
                    <Input
                        id="retellApiKey"
                        type="password"
                        value={formData.retellApiKey}
                        onChange={(e) => {
                            setFormData({ ...formData, retellApiKey: e.target.value });
                            setKeysSaved(false);
                            setSyncResult(null);
                        }}
                        placeholder={hadMasked.retellApiKey ? `Key set (${agency.retell_api_key}) — type to replace` : 'Enter your Retell API key'}
                    />
                    <p className="text-xs text-muted-foreground">
                        Find your API key at{' '}
                        <a href="https://dashboard.retellai.com" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                            dashboard.retellai.com
                        </a>
                    </p>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="vapiApiKey">Vapi API Key</Label>
                    <Input
                        id="vapiApiKey"
                        type="password"
                        value={formData.vapiApiKey}
                        onChange={(e) => {
                            setFormData({ ...formData, vapiApiKey: e.target.value });
                            setKeysSaved(false);
                            setSyncResult(null);
                        }}
                        placeholder={hadMasked.vapiApiKey ? `Key set (${agency.vapi_api_key}) — type to replace` : 'Enter your Vapi API key'}
                    />
                    <p className="text-xs text-muted-foreground">
                        Find your API key at{' '}
                        <a href="https://dashboard.vapi.ai" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                            dashboard.vapi.ai
                        </a>
                    </p>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="vapiPublicKey">Vapi Public Key</Label>
                    <Input
                        id="vapiPublicKey"
                        type="text"
                        value={formData.vapiPublicKey}
                        onChange={(e) => {
                            setFormData({ ...formData, vapiPublicKey: e.target.value });
                            setKeysSaved(false);
                            setSyncResult(null);
                        }}
                        placeholder={hadMasked.vapiPublicKey ? `Key set (${agency.vapi_public_key}) — type to replace` : 'Enter your Vapi Public key'}
                    />
                    <p className="text-xs text-muted-foreground">
                        Required for test calls. Find under &quot;Public Key&quot; in your{' '}
                        <a href="https://dashboard.vapi.ai" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                            Vapi Dashboard
                        </a>
                    </p>
                </div>
                {hadMasked.blandApiKey && (
                <div className="space-y-2">
                    <Label htmlFor="blandApiKey">Bland API Key</Label>
                    <Input
                        id="blandApiKey"
                        type="password"
                        value={formData.blandApiKey}
                        onChange={(e) => {
                            setFormData({ ...formData, blandApiKey: e.target.value });
                            setKeysSaved(false);
                            setSyncResult(null);
                        }}
                        placeholder={hadMasked.blandApiKey ? `Key set (${agency.bland_api_key}) — type to replace` : 'Enter your Bland API key'}
                    />
                    <p className="text-xs text-muted-foreground">
                        Find your API key at{' '}
                        <a href="https://app.bland.ai/dashboard" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                            app.bland.ai/dashboard
                        </a>
                    </p>
                </div>
                )}
                <div className="space-y-2">
                    <Label htmlFor="elevenlabsApiKey">ElevenLabs API Key</Label>
                    <Input
                        id="elevenlabsApiKey"
                        type="password"
                        value={formData.elevenlabsApiKey}
                        onChange={(e) => {
                            setFormData({ ...formData, elevenlabsApiKey: e.target.value });
                            setKeysSaved(false);
                            setSyncResult(null);
                        }}
                        placeholder={hadMasked.elevenlabsApiKey ? `Key set (${agency.elevenlabs_api_key}) — type to replace` : 'Enter your ElevenLabs API key'}
                    />
                    <p className="text-xs text-muted-foreground">
                        Find your API key at{' '}
                        <a href="https://elevenlabs.io/app/developers/api-keys" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                            elevenlabs.io/app/developers/api-keys
                        </a>
                    </p>
                </div>

                {keysError && (
                    <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 rounded-md">
                        {keysError}
                    </div>
                )}

                {syncResult && (
                    <div className={`p-3 text-sm rounded-md ${syncResult.startsWith('Error') ? 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50' : 'text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-950/50'}`}>
                        {syncResult}
                    </div>
                )}

                <Separator />

                <div className="flex gap-3">
                    <Button
                        onClick={handleSaveApiKeys}
                        disabled={savingKeys || (!hasKey('retellApiKey', formData.retellApiKey) && !hasKey('vapiApiKey', formData.vapiApiKey) && !hasKey('vapiPublicKey', formData.vapiPublicKey) && !hasKey('blandApiKey', formData.blandApiKey) && !hasKey('elevenlabsApiKey', formData.elevenlabsApiKey))}
                        variant={keysSaved ? 'outline' : 'default'}
                    >
                        {savingKeys ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Saving...
                            </>
                        ) : keysSaved ? (
                            <>
                                <CheckCircle2 className="h-4 w-4 mr-2 text-green-500" />
                                Keys Saved
                            </>
                        ) : (
                            'Save API Keys'
                        )}
                    </Button>
                    <Button
                        variant="outline"
                        onClick={handleSyncAgents}
                        disabled={syncing || (!hasKey('retellApiKey', formData.retellApiKey) && !hasKey('vapiApiKey', formData.vapiApiKey) && !hasKey('vapiPublicKey', formData.vapiPublicKey) && !hasKey('blandApiKey', formData.blandApiKey) && !hasKey('elevenlabsApiKey', formData.elevenlabsApiKey))}
                    >
                        {syncing ? (
                            <>
                                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                Syncing...
                            </>
                        ) : (
                            <>
                                <RefreshCw className="h-4 w-4 mr-2" />
                                Sync Agents
                            </>
                        )}
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}
