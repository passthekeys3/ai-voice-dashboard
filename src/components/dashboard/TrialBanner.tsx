import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { trialHeadline, type TrialStatus } from '@/lib/billing/trial';

export function TrialBanner({ trial }: { trial: TrialStatus }) {
    return (
        <div
            role="status"
            className="flex shrink-0 items-center justify-between gap-3 border-b border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900 sm:px-6 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200"
        >
            <p className="flex min-w-0 items-center gap-2">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                    <span className="font-medium">{trialHeadline(trial)}.</span>
                    {trial.daysLeft > 0 && <span className="hidden sm:inline"> Every Agency feature is included until then.</span>}
                </span>
            </p>
            <Button size="sm" className="shrink-0" asChild>
                <Link href="/billing/upgrade">Choose a plan</Link>
            </Button>
        </div>
    );
}
