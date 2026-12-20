'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Loader2, Pause, Play, XCircle } from 'lucide-react';
import { toast } from '@/lib/toast';

interface CampaignActionsProps {
    campaignId: string;
    status: 'active' | 'paused' | 'cancelled';
    hasOpenCalls: boolean;
}

export function CampaignActions({ campaignId, status, hasOpenCalls }: CampaignActionsProps) {
    const router = useRouter();
    const [busy, setBusy] = useState<string | null>(null);
    const [confirmCancel, setConfirmCancel] = useState(false);

    if (status === 'cancelled' || !hasOpenCalls) return null;

    const run = async (action: 'pause' | 'resume' | 'cancel') => {
        setBusy(action);
        try {
            const res = await fetch(`/api/campaigns/${campaignId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok) {
                toast.error(typeof json.error === 'string' ? json.error : 'Something went wrong');
                return;
            }
            const verb = action === 'pause' ? 'Paused' : action === 'resume' ? 'Resumed' : 'Cancelled';
            toast.success(`${verb}: ${json.data?.changed ?? 0} calls updated`);
            router.refresh();
        } finally {
            setBusy(null);
            setConfirmCancel(false);
        }
    };

    return (
        <div className="flex flex-wrap gap-2">
            {status === 'active' ? (
                <Button variant="outline" onClick={() => run('pause')} disabled={!!busy}>
                    {busy === 'pause' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Pause className="mr-2 h-4 w-4" />}
                    Pause
                </Button>
            ) : (
                <Button variant="outline" onClick={() => run('resume')} disabled={!!busy}>
                    {busy === 'resume' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                    Resume
                </Button>
            )}
            {confirmCancel ? (
                <Button variant="destructive" onClick={() => run('cancel')} disabled={!!busy}>
                    {busy === 'cancel' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Cancel remaining calls
                </Button>
            ) : (
                <Button variant="ghost" onClick={() => setConfirmCancel(true)} disabled={!!busy}>
                    <XCircle className="mr-2 h-4 w-4" />
                    Cancel campaign
                </Button>
            )}
        </div>
    );
}
