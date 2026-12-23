'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { errorText } from '@/lib/error-text';

export function SyncButton() {
    const [syncing, setSyncing] = useState(false);
    const router = useRouter();
    const [result, setResult] = useState<string | null>(null);

    const handleSync = async () => {
        setSyncing(true);
        setResult(null);

        try {
            const response = await fetch('/api/sync', {
                method: 'POST',
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                setResult(`Error: ${errorText(errData, 'Sync failed')}`);
                return;
            }

            const data = await response.json();
            if (data.results.agents.synced === 0 && data.results.agents.errors > 0) {
                const failed = (data.results.agents.failedProviders || []).join(', ');
                setResult(`Error: Could not reach ${failed || 'your provider'}. Check the API key.`);
                return;
            }
            const { synced, removed = [], kept = [] } = data.results.agents;
            const count = (n: number) => `${n} ${n === 1 ? 'agent' : 'agents'}`;
            const message = [
                `Synced ${count(synced)}, ${data.results.calls.synced} calls`,
                removed.length > 0 && `Removed ${count(removed.length)} deleted at the provider`,
                kept.length > 0 && `Kept ${count(kept.length)} deleted at the provider, for the history`,
            ].filter(Boolean).join('. ');
            setResult(message);
            toast.success(message);
            router.refresh();
        } catch (_err) {
            setResult('Failed to sync');
        } finally {
            setSyncing(false);
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant="outline" onClick={handleSync} disabled={syncing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync from Providers'}
            </Button>
            {result && (
                <span className={`text-sm ${result.startsWith('Error') ? 'text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                    {result}
                </span>
            )}
        </div>
    );
}
