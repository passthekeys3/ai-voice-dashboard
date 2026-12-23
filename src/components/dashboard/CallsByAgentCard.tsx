import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function CallsByAgentCard({ agents }: { agents: { id: string; name: string; calls: number }[] }) {
    const total = agents.reduce((sum, agent) => sum + agent.calls, 0);

    return (
        <Card className="flex min-w-0 flex-col md:col-span-3">
            <CardHeader>
                <CardTitle>Calls by agent</CardTitle>
            </CardHeader>
            <CardContent className="max-h-[400px] flex-1 space-y-4 overflow-auto">
                {agents.length === 0 && <p className="text-sm text-muted-foreground">No calls in this period</p>}
                {agents.map((agent) => (
                    <div key={agent.id} className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate font-medium">{agent.name}</span>
                            <span className="shrink-0 text-muted-foreground">
                                {agent.calls.toLocaleString('en-US')} {agent.calls === 1 ? 'call' : 'calls'}
                            </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                            <div className="h-2 rounded-full bg-blue-500" style={{ width: `${(agent.calls / total) * 100}%` }} />
                        </div>
                    </div>
                ))}
            </CardContent>
        </Card>
    );
}
