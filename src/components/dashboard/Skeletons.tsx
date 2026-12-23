import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';

// ============================================================================
// StatCardSkeleton - Individual stat card skeleton
// Matches the structure of cards in AnalyticsCards.tsx
// ============================================================================

// ============================================================================
// PageHeaderSkeleton - Skeleton for page title and description
// ============================================================================

// ============================================================================
// TableSkeleton - Skeleton for data tables
// Matches the structure of CallsTable.tsx
// ============================================================================

// ============================================================================
// CardGridSkeleton - Skeleton for agent/client card grids
// Matches the structure of AgentCard.tsx
// ============================================================================

// ============================================================================
// ChartSkeleton - Skeleton for the usage chart area
// Matches the structure of UsageChart.tsx
// ============================================================================

interface ChartSkeletonProps {
    height?: number;
    showTitle?: boolean;
}

export function ChartSkeleton({
    height = 300,
    showTitle = true
}: ChartSkeletonProps) {
    return (
        <Card className="col-span-4">
            {showTitle && (
                <CardHeader>
                    <Skeleton className="h-6 w-28" />
                </CardHeader>
            )}
            <CardContent>
                <div className="relative" style={{ height }}>
                    {/* Y-axis labels */}
                    <div className="absolute left-0 top-0 bottom-8 w-8 flex flex-col justify-between">
                        {Array.from({ length: 5 }).map((_, i) => (
                            <Skeleton key={i} className="h-3 w-6" />
                        ))}
                    </div>

                    {/* Chart area with bars */}
                    <div className="absolute left-10 right-0 top-0 bottom-8 flex items-end gap-2">
                        {[45, 72, 38, 85, 52, 68, 41, 79, 55, 63, 48, 76].map((barHeight, i) => (
                            <div key={i} className="flex-1 flex flex-col items-center">
                                <Skeleton
                                    className="w-full rounded-t-sm"
                                    style={{
                                        height: `${barHeight}%`,
                                    }}
                                />
                            </div>
                        ))}
                    </div>

                    {/* X-axis labels */}
                    <div className="absolute left-10 right-0 bottom-0 h-6 flex justify-between">
                        {Array.from({ length: 6 }).map((_, i) => (
                            <Skeleton key={i} className="h-3 w-10" />
                        ))}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

// ============================================================================
// Composite Skeletons - Common dashboard patterns
// ============================================================================
