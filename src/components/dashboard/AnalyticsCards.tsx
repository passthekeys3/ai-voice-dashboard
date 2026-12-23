import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { averageScore, completedRate, type Performance } from '@/lib/analytics/performance';
import { cn, formatDuration } from '@/lib/utils';

interface AnalyticsCardsProps {
    current: Performance;
    /** The period before. Leave out when there is nothing to compare with (all time). */
    previous?: Performance | null;
    /** Length of both periods, to say what the changes compare with */
    days?: number | null;
    showCosts: boolean;
    /** Agency staff can switch call analysis on; clients just don't see cards without data */
    isStaff?: boolean;
    links?: { calls?: string; analytics?: string; cost?: string };
}

interface CardData {
    title: string;
    value: string;
    href?: string;
    /** What the number covers, or why there is none */
    note?: React.ReactNode;
    change?: { text: string; good: boolean | null } | null;
}

/** Growth in percent. Null when the period before had nothing to grow from. */
function growth(current: number, previous: number | undefined): CardData['change'] {
    if (!previous) return null;
    const percent = Math.round(((current - previous) / previous) * 100);
    return { text: `${percent > 0 ? '+' : ''}${percent}%`, good: percent === 0 ? null : percent > 0 };
}

/** Rates and scores differ in points: 80% to 84% is +4 points, not +5%. */
function points(current: number | null, previous: number | null): CardData['change'] {
    if (current === null || previous === null) return null;
    const diff = Math.round(current) - Math.round(previous);
    return { text: `${diff > 0 ? '+' : ''}${diff} ${Math.abs(diff) === 1 ? 'pt' : 'pts'}`, good: diff === 0 ? null : diff > 0 };
}

/**
 * Rendered on the server on purpose: with `showCosts` off, the cost never reaches the browser.
 */
export function AnalyticsCards({ current, previous, days, showCosts, isStaff = false, links }: AnalyticsCardsProps) {
    const score = averageScore(current);
    const completed = completedRate(current);
    const hasOutcomes = current.analyzed > 0;

    const cards: CardData[] = [
        {
            title: 'Total calls',
            value: current.calls.toLocaleString('en-US'),
            href: links?.calls,
            change: growth(current.calls, previous?.calls),
        },
        ...(hasOutcomes || isStaff ? [{
            title: 'Bookings',
            value: hasOutcomes ? current.booked.toLocaleString('en-US') : '–',
            href: hasOutcomes ? links?.analytics : undefined,
            change: hasOutcomes && previous?.analyzed ? growth(current.booked, previous.booked) : null,
            note: !hasOutcomes
                ? <>Turn on call analysis for a <Link href="/clients" className="underline underline-offset-2 hover:text-foreground">client</Link></>
                : current.analyzed < current.calls ? `from ${current.analyzed.toLocaleString('en-US')} analyzed calls` : undefined,
        }] : []),
        ...(score !== null || isStaff ? [{
            title: 'Call score',
            value: score === null ? '–' : `${Math.round(score)}/100`,
            href: links?.analytics,
            change: previous ? points(score, averageScore(previous)) : null,
        }] : []),
        {
            title: 'Completed calls',
            value: completed === null ? '–' : `${Math.round(completed)}%`,
            href: links?.analytics,
            change: previous ? points(completed, completedRate(previous)) : null,
        },
        {
            title: 'Talk time',
            value: formatDuration(current.seconds),
            href: links?.analytics,
            change: growth(current.seconds, previous?.seconds),
        },
    ];
    if (showCosts) {
        const change = growth(current.costCents, previous?.costCents);
        cards.push({
            title: 'Cost',
            value: `$${(current.costCents / 100).toFixed(2)}`,
            href: links?.cost,
            // Costs rise with calls, so neither direction is good or bad
            change: change && { ...change, good: null },
        });
    }

    return (
        <div className="space-y-2">
            {previous && (
                <p className="text-xs text-muted-foreground">
                    {previous.calls > 0
                        ? `Changes compare with the ${days} days before.`
                        : `No calls in the ${days} days before, so there is nothing to compare with yet.`}
                </p>
            )}
            <div className={cn(
                'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3',
                { 3: 'xl:grid-cols-3', 4: 'xl:grid-cols-4', 5: 'xl:grid-cols-5', 6: 'xl:grid-cols-6' }[cards.length],
            )}>
                {cards.map((card) => {
                    const content = (
                        <Card className={cn('h-full gap-0 py-4', card.href && 'transition-shadow hover:shadow-md')}>
                            <CardContent className="space-y-1 px-4">
                                <p className="text-sm font-medium text-muted-foreground">{card.title}</p>
                                <div className="text-2xl font-semibold tracking-tight">{card.value}</div>
                                {card.change && (
                                    <p className={cn('text-xs font-medium', {
                                        'text-emerald-700 dark:text-emerald-400': card.change.good === true,
                                        'text-red-700 dark:text-red-400': card.change.good === false,
                                        'text-muted-foreground': card.change.good === null,
                                    })}>
                                        {card.change.text}
                                    </p>
                                )}
                                {card.note && <p className="text-xs text-muted-foreground">{card.note}</p>}
                            </CardContent>
                        </Card>
                    );
                    return card.href
                        ? <Link key={card.title} href={card.href} className="block rounded-xl">{content}</Link>
                        : <div key={card.title}>{content}</div>;
                })}
            </div>
        </div>
    );
}
