import { Badge } from '@/components/ui/badge';
import type { CampaignDisplayStatus } from '@/lib/campaigns/contacts';

const LABELS: Record<CampaignDisplayStatus, { label: string; variant: 'secondary' | 'outline' | 'destructive' | 'info' | 'success' }> = {
    scheduled: { label: 'Scheduled', variant: 'outline' },
    running: { label: 'Running', variant: 'info' },
    paused: { label: 'Paused', variant: 'secondary' },
    cancelled: { label: 'Cancelled', variant: 'destructive' },
    completed: { label: 'Completed', variant: 'success' },
};

export function CampaignStatusBadge({ status }: { status: CampaignDisplayStatus }) {
    const { label, variant } = LABELS[status];
    return <Badge variant={variant}>{label}</Badge>;
}
