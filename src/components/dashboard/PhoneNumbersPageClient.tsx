'use client';

import { useState, useCallback } from 'react';
import { PhoneNumbersList } from './PhoneNumbersList';
import { SyncPhoneNumbersButton } from './SyncPhoneNumbersButton';
import { BuyPhoneNumberButton } from './BuyPhoneNumberButton';
import type { PhoneNumber } from '@/types';

interface PhoneNumbersPageClientProps {
    initialPhoneNumbers: PhoneNumber[];
    agents: { id: string; name: string; provider?: string }[];
    configuredProviders: string[];
}

export function PhoneNumbersPageClient({ initialPhoneNumbers, agents, configuredProviders }: PhoneNumbersPageClientProps) {
    const [phoneNumbers, setPhoneNumbers] = useState(initialPhoneNumbers);

    const refetch = useCallback(async () => {
        try {
            const res = await fetch('/api/phone-numbers');
            if (res.ok) {
                const data = await res.json();
                setPhoneNumbers(data.data || []);
            }
        } catch {
            // Silently fail — the toast from the action will still show
        }
    }, []);

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-lg font-semibold">Phone numbers</h1>
                <div className="flex flex-wrap gap-2">
                    <SyncPhoneNumbersButton onSyncComplete={refetch} />
                    <BuyPhoneNumberButton
                        agents={agents}
                        configuredProviders={configuredProviders}
                        onPurchaseComplete={refetch}
                    />
                </div>
            </div>

            <PhoneNumbersList
                phoneNumbers={phoneNumbers}
                agents={agents}
                onDataChange={refetch}
            />
        </>
    );
}
