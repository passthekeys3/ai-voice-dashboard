'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { PricingTable } from '@/components/dashboard/PricingTable';
import { useConfirm } from '@/components/ui/use-confirm';
import { describePlanSwitch } from '@/lib/billing/describe-plan-switch';
import { toast } from '@/lib/toast';
import type { PlanChoice } from '@/lib/onboarding/signup-intent';
import type { PlanTier, PlanType } from '@/types/database';
import { errorText } from '@/lib/error-text';

type BillingInterval = 'monthly' | 'yearly';

interface UpgradePlansProps {
    picked?: PlanChoice;
    /** The plan the agency pays for now, if any */
    current?: PlanChoice;
    clientCount?: number;
}

export function UpgradePlans({ picked, current, clientCount = 0 }: UpgradePlansProps) {
    const router = useRouter();
    const { confirm, confirmDialog } = useConfirm();
    const [loading, setLoading] = useState(false);
    const [loadingTier, setLoadingTier] = useState<PlanTier | null>(null);
    const [error, setError] = useState<string | null>(null);

    const switchPlan = async (from: PlanChoice, to: PlanChoice) => {
        setLoading(true);
        setLoadingTier(to.tier);
        setError(null);
        const send = async (path: string, method: string, body: object) => {
            const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(errorText(data, 'Something went wrong. Your plan has not changed.'));
            return data;
        };

        try {
            const price = await send('/api/billing/subscription/preview', 'POST', to);
            if (!(await confirm(describePlanSwitch(from, to, price, clientCount)))) return;
            await send('/api/billing/subscription', 'PATCH', { ...to, proration_date: price.proration_date });
            toast.success('Plan changed');
            router.push('/billing');
            router.refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong');
        } finally {
            setLoading(false);
            setLoadingTier(null);
        }
    };

    const handleSelectTier = async (tier: PlanTier, interval: BillingInterval = 'monthly', planType: PlanType = 'self_service') => {
        if (current) return switchPlan(current, { tier, interval, planType });

        setLoading(true);
        setLoadingTier(tier);
        setError(null);

        try {
            const response = await fetch('/api/billing/checkout', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tier,
                    interval,
                    planType,
                    return_url: window.location.origin + '/billing',
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(errorText(data, 'Failed to create checkout session'));
            }

            if (data.url) {
                window.location.href = data.url;
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong');
            setLoading(false);
            setLoadingTier(null);
        }
    };

    return (
        <div className="flex flex-col h-full">
            <div className="flex-1 p-4 sm:p-6 space-y-6 overflow-auto">
                <Link
                    href="/billing"
                    className="text-sm text-muted-foreground hover:text-foreground flex items-center gap-1 mb-4"
                >
                    <ArrowLeft className="h-4 w-4" /> Back to Billing
                </Link>

                <div className="text-center max-w-2xl mx-auto">
                    <h1 className="text-3xl font-bold tracking-tight">{current ? 'Change your plan' : 'Choose Your Plan'}</h1>
                </div>

                {error && (
                    <div className="p-3 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/20 rounded-md text-center max-w-xl mx-auto">
                        {error}
                    </div>
                )}

                <div className="max-w-5xl mx-auto">
                    <PricingTable
                        onSelectTier={handleSelectTier}
                        loading={loading}
                        loadingTier={loadingTier}
                        buttonLabel="Subscribe"
                        picked={current ? undefined : picked}
                        currentTier={current?.tier}
                        currentPlanType={current?.planType}
                        currentInterval={current?.interval}
                        clientCount={clientCount}
                    />
                </div>

                <p className="text-center text-sm text-muted-foreground">
                    Pay yearly and save 2 months. You can upgrade, downgrade, or cancel at any time.
                </p>
            </div>
            {confirmDialog}
        </div>
    );
}
