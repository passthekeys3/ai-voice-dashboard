/** Call totals for a period. Used by the analytics API and by the AI assistant tools. */

import type { SupabaseClient } from '@supabase/supabase-js';
import { ServiceError } from '@/lib/service-error';
import { fetchAll } from '@/lib/supabase/fetch-all';

export interface CallRow {
    id: string;
    agent_id: string | null;
    client_id: string | null;
    status: string | null;
    started_at: string;
    duration_seconds: number | null;
    cost_cents: number | null;
}

export interface CallAnalytics {
    total_calls: number;
    total_minutes: number;
    total_cost: number;
    success_rate: number;
    avg_call_duration: number;
    calls_by_day: { date: string; count: number }[];
    calls_by_agent: { agent_id: string; agent_name: string; count: number }[];
}

interface Period {
    clientId?: string | null;
    start: Date;
    end: Date;
}

/** Every call by `agentIds` in the period, newest first. */
export async function loadCalls(
    supabase: SupabaseClient,
    { agentIds, clientId, start, end }: Period & { agentIds: string[] },
): Promise<CallRow[]> {
    if (agentIds.length === 0) return [];
    const { data, error } = await fetchAll<CallRow>((from, to) => {
        let query = supabase
            .from('calls')
            .select('id, agent_id, client_id, status, started_at, duration_seconds, cost_cents')
            .in('agent_id', agentIds)
            .gte('started_at', start.toISOString())
            .lte('started_at', end.toISOString());
        if (clientId) query = query.eq('client_id', clientId);
        return query.order('started_at', { ascending: false }).order('id').range(from, to);
    });
    if (error) {
        console.error('Analytics calls query error:', error.code);
        throw new ServiceError(500, 'Failed to fetch analytics');
    }
    return data;
}

const round = (n: number) => Math.round(n * 100) / 100;
const day = (d: Date) => d.toISOString().slice(0, 10);

export async function loadCallAnalytics(
    supabase: SupabaseClient,
    { agents, ...period }: Period & { agents: { id: string; name: string }[] },
): Promise<CallAnalytics> {
    if (agents.length === 0) {
        return {
            total_calls: 0, total_minutes: 0, total_cost: 0, success_rate: 0, avg_call_duration: 0,
            calls_by_day: [], calls_by_agent: [],
        };
    }

    const calls = await loadCalls(supabase, { ...period, agentIds: agents.map((a) => a.id) });
    const total = calls.length;
    const minutes = calls.reduce((sum, c) => sum + (c.duration_seconds || 0), 0) / 60;
    const cost = calls.reduce((sum, c) => sum + (c.cost_cents || 0), 0) / 100;
    const completed = calls.filter((c) => c.status === 'completed').length;

    const byDay = new Map<string, number>();
    const byAgent = new Map<string, number>();
    for (const call of calls) {
        const date = day(new Date(call.started_at));
        byDay.set(date, (byDay.get(date) ?? 0) + 1);
        if (call.agent_id) byAgent.set(call.agent_id, (byAgent.get(call.agent_id) ?? 0) + 1);
    }

    // Days without calls are listed with a zero
    const callsByDay: CallAnalytics['calls_by_day'] = [];
    for (const d = new Date(period.start); d <= period.end; d.setDate(d.getDate() + 1)) {
        callsByDay.push({ date: day(d), count: byDay.get(day(d)) ?? 0 });
    }

    const names = new Map(agents.map((a) => [a.id, a.name]));
    return {
        total_calls: total,
        total_minutes: round(minutes),
        total_cost: round(cost),
        success_rate: total > 0 ? round((completed / total) * 100) : 0,
        avg_call_duration: total > 0 ? round(minutes / total) : 0,
        calls_by_day: callsByDay,
        calls_by_agent: [...byAgent]
            .map(([id, count]) => ({ agent_id: id, agent_name: names.get(id) || 'Unknown', count }))
            .sort((a, b) => b.count - a.count),
    };
}
