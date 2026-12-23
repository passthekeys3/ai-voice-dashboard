'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { TimeRangeFilter } from './TimeRangeFilter';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface AnalyticsFiltersProps {
    /** Clients an agency admin can switch between. Omit for client users. */
    clients?: { id: string; name: string }[];
    /** Currently selected client id (validated server-side). */
    selectedClientId?: string;
}

export function AnalyticsFilters({ clients, selectedClientId }: AnalyticsFiltersProps) {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const currentDays = searchParams.get('days') || '30';

    const push = (params: URLSearchParams) => {
        const query = params.toString();
        router.push(query ? `${pathname}?${query}` : pathname);
    };

    const handleDaysChange = (days: string) => {
        const params = new URLSearchParams(searchParams.toString());
        if (days === '30') {
            params.delete('days');
        } else {
            params.set('days', days);
        }
        push(params);
    };

    const handleClientChange = (clientId: string) => {
        const params = new URLSearchParams(searchParams.toString());
        if (clientId === 'all') {
            params.delete('client_id');
        } else {
            params.set('client_id', clientId);
        }
        push(params);
    };

    return (
        <div className="flex flex-wrap items-center gap-2">
            {clients && clients.length > 0 && (
                <Select value={selectedClientId ?? 'all'} onValueChange={handleClientChange}>
                    <SelectTrigger className="w-[180px]" aria-label="Filter by client">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All clients</SelectItem>
                        {clients.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                                {c.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            <TimeRangeFilter value={currentDays} onChange={handleDaysChange} />
        </div>
    );
}
