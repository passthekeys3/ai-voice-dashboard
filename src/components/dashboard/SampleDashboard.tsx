import Link from 'next/link';
import { AnalyticsCards } from '@/components/dashboard/AnalyticsCards';
import { UsageChart } from '@/components/dashboard/UsageChartLazy';
import { CallsTable } from '@/components/dashboard/CallsTable';
import type { SampleDashboardData } from '@/lib/onboarding/sample-data';

/**
 * Preview of the dashboard with fictional data, for admins who skipped onboarding.
 * The banner sits outside the `inert` region so its link stays clickable; everything
 * inside is non-interactive because sample rows would link to pages that don't exist.
 */
export function SampleDashboard({ data }: { data: SampleDashboardData }) {
    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-dashed bg-muted/50 px-4 py-3 text-sm">
                <p>
                    <span className="font-medium">Sample data.</span>{' '}
                    <span className="text-muted-foreground">Connect a provider to see your own calls.</span>
                </p>
                <Link href="/onboarding?step=provider" className="font-medium underline underline-offset-4 hover:text-foreground">
                    Connect a provider
                </Link>
            </div>

            <div inert className="space-y-5 sm:space-y-6 select-none">
                <AnalyticsCards
                    totalCalls={data.stats.totalCalls}
                    totalMinutes={data.stats.totalMinutes}
                    totalCost={data.stats.totalCost}
                    successRate={data.stats.successRate}
                />
                <div className="grid gap-4 md:grid-cols-4">
                    <UsageChart data={data.callVolume} />
                </div>
                <div>
                    <h3 className="text-lg font-semibold mb-3">Recent Calls</h3>
                    <CallsTable calls={data.recentCalls} showClient showTranscripts={false} allowPlayback={false} />
                </div>
            </div>
        </div>
    );
}
