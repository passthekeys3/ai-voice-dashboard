'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { toast } from '@/lib/toast';

export function SyncButton() {
    const [syncing, setSyncing] = useState(false);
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
                setResult(`Error: ${errData.error || 'Sync failed'}`);
                return;
            }

            const data = await response.json();
            if (data.results.agents.synced === 0 && data.results.agents.errors > 0) {
                const failed = (data.results.agents.failedProviders || []).join(', ');
                setResult(`Error: Could not reach ${failed || 'your provider'}. Check the API key.`);
                return;
            }
            const message = `Synced ${data.results.agents.synced} agents, ${data.results.calls.synced} calls`;
            setResult(message);
            toast.success(message);
        } catch (_err) {
            setResult('Failed to sync');
        } finally {
            setSyncing(false);
        }
    };

    return (
        <div className="flex items-center gap-4">
            <Button onClick={handleSync} disabled={syncing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync from Providers'}
            </Button>
            {result && (
                <span className={`text-sm ${result.startsWith('Error') ? 'text-red-500' : 'text-green-600'}`}>
                    {result}
                </span>
            )}
        </div>
    );
}
