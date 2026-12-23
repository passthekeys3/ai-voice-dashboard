import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { averageScore, NO_CALLS, type ClientPerformance } from '@/lib/analytics/performance';

const SHOWN = 8;

interface ClientResultsCardProps {
    clients: { id: string; name: string }[];
    results: ClientPerformance[];
    /** `?days=` value to carry over to the client's analytics */
    days: string;
}

/** Every client with its calls and bookings, busiest first, so a client that went quiet is easy to spot. */
export function ClientResultsCard({ clients, results, days }: ClientResultsCardProps) {
    const byId = new Map(results.map((r) => [r.clientId, r.current]));
    const rows = clients
        .map((client) => ({ ...client, totals: byId.get(client.id) ?? NO_CALLS }))
        .sort((a, b) => b.totals.calls - a.totals.calls || a.name.localeCompare(b.name));
    const unassigned = byId.get(null)?.calls ?? 0;

    return (
        <Card className="min-w-0 md:col-span-3">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
                <CardTitle className="text-base">Clients</CardTitle>
                <Link href="/clients" className="text-xs text-muted-foreground transition-colors hover:text-foreground">
                    {clients.length > SHOWN ? `View all ${clients.length}` : 'View all'} &rarr;
                </Link>
            </CardHeader>
            <CardContent className="pt-0">
                <table className="w-full table-fixed text-sm">
                    <thead className="text-xs text-muted-foreground">
                        <tr className="border-b">
                            <th scope="col" className="pb-2 text-left font-medium">Client</th>
                            <th scope="col" className="w-14 pb-2 text-right font-medium">Calls</th>
                            <th scope="col" className="w-20 pb-2 text-right font-medium">Bookings</th>
                            <th scope="col" className="w-14 pb-2 text-right font-medium">Score</th>
                        </tr>
                    </thead>
                    <tbody className="tabular-nums">
                        {rows.slice(0, SHOWN).map(({ id, name, totals }) => {
                            const score = averageScore(totals);
                            return (
                                <tr key={id} className="border-b last:border-b-0">
                                    <td className="truncate py-2 pr-2">
                                        <Link href={`/analytics?client_id=${id}&days=${days}`} className="font-medium hover:underline">
                                            {name}
                                        </Link>
                                    </td>
                                    <td className="py-2 text-right">{totals.calls.toLocaleString('en-US')}</td>
                                    <td className="py-2 text-right">{totals.analyzed > 0 ? totals.booked.toLocaleString('en-US') : '–'}</td>
                                    <td className="py-2 text-right">{score === null ? '–' : Math.round(score)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {unassigned > 0 && (
                    <p className="mt-3 text-xs text-muted-foreground">
                        {unassigned.toLocaleString('en-US')} more {unassigned === 1 ? 'call' : 'calls'} from agents without a client.
                    </p>
                )}
            </CardContent>
        </Card>
    );
}
