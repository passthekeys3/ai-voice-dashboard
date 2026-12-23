import { Card, CardContent } from '@/components/ui/card';
import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { describeKpi } from '@/lib/kpis/describe';
import { formatKpiValue, type KpiResult } from '@/lib/kpis/evaluate';

interface KpiCardsProps {
    results: KpiResult[];
    /** True when the call cap was hit and numbers cover only the most recent calls. */
    truncated?: boolean;
    /** Label for the comparison, e.g. "vs previous 30 days". */
    comparisonLabel?: string;
}

function ChangeBadge({ result, comparisonLabel }: { result: KpiResult; comparisonLabel?: string }) {
    const { change } = result;
    if (!change) return null;

    const Icon = change.direction === 'up' ? TrendingUp : change.direction === 'down' ? TrendingDown : Minus;
    const unit = change.kind === 'points' ? ' pts' : '%';
    const sign = change.direction === 'up' ? '+' : change.direction === 'down' ? '-' : '';

    return (
        <p
            className={cn(
                'mt-2 flex items-center gap-1 text-xs',
                change.direction === 'up' && 'text-emerald-700 dark:text-emerald-400',
                change.direction === 'down' && 'text-red-600 dark:text-red-400',
                change.direction === 'flat' && 'text-muted-foreground',
            )}
        >
            <Icon className="h-3 w-3" aria-hidden="true" />
            <span>
                {sign}
                {change.amount}
                {unit}
            </span>
            {comparisonLabel && <span className="text-muted-foreground">{comparisonLabel}</span>}
        </p>
    );
}

export function KpiCards({ results, truncated, comparisonLabel }: KpiCardsProps) {
    if (results.length === 0) return null;

    return (
        <section aria-label="Custom KPIs" className="space-y-2">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {results.map((result) => {
                    const { kpi } = result;
                    return (
                        <Card key={kpi.id}>
                            <CardContent className="pt-6">
                                <p className="text-sm font-medium text-muted-foreground truncate" title={kpi.name}>
                                    {kpi.name}
                                </p>
                                <p className="mt-1 text-3xl font-bold tracking-tight">
                                    {formatKpiValue(kpi, result.value)}
                                </p>
                                <ChangeBadge result={result} comparisonLabel={comparisonLabel} />
                                <p className="mt-2 text-xs text-muted-foreground line-clamp-2">
                                    {kpi.description || describeKpi(kpi)}
                                </p>
                                {kpi.metric !== 'count' && (
                                    <p className="mt-1 text-xs text-muted-foreground">
                                        {result.matched.toLocaleString('en-US')} of {result.total.toLocaleString('en-US')} calls
                                    </p>
                                )}
                            </CardContent>
                        </Card>
                    );
                })}
            </div>
            {truncated && (
                <p className="text-xs text-muted-foreground">
                    KPIs are based on the most recent 50,000 calls in this range.
                </p>
            )}
        </section>
    );
}
