import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { Performance } from '@/lib/analytics/performance';
import { formatDuration } from '@/lib/utils';

/** Averages per call. With `showCosts` off, the cost never reaches the browser. */
export function AverageCards({ totals, showCosts }: { totals: Performance; showCosts: boolean }) {
    const perCall = (sum: number) => (totals.calls > 0 ? sum / totals.calls : 0);

    return (
        <div className="grid gap-4 md:grid-cols-2">
            <Card>
                <CardHeader><CardTitle>Average call length</CardTitle></CardHeader>
                <CardContent className="text-3xl font-semibold tracking-tight">
                    {formatDuration(Math.round(perCall(totals.seconds)))}
                </CardContent>
            </Card>
            {showCosts && (
                <Card>
                    <CardHeader><CardTitle>Average cost per call</CardTitle></CardHeader>
                    <CardContent className="text-3xl font-semibold tracking-tight">
                        ${(perCall(totals.costCents) / 100).toFixed(2)}
                    </CardContent>
                </Card>
            )}
        </div>
    );
}
