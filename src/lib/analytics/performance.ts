/** Call totals for a period, the one before it, and each client. Used by the dashboard and analytics pages. */

import type { SupabaseClient } from '@supabase/supabase-js';

export interface Performance {
    calls: number;
    completed: number;
    seconds: number;
    costCents: number;
    /** Calls with an outcome from call analysis: without any, bookings are unknown rather than zero */
    analyzed: number;
    booked: number;
    scored: number;
    scoreTotal: number;
}

export interface ClientPerformance {
    /** null: calls handled by agents that belong to no client */
    clientId: string | null;
    current: Performance;
    previous: Performance;
}

export const NO_CALLS: Performance = {
    calls: 0, completed: 0, seconds: 0, costCents: 0, analyzed: 0, booked: 0, scored: 0, scoreTotal: 0,
};

export const averageScore = (p: Performance) => (p.scored > 0 ? p.scoreTotal / p.scored : null);
export const completedRate = (p: Performance) => (p.calls > 0 ? (p.completed / p.calls) * 100 : null);

const PERIODS = ['7', '30', '90', 'all'];
const DAY = 24 * 60 * 60 * 1000;

export interface Period {
    /** null: all time, which has nothing to compare with */
    days: number | null;
    since: Date;
    previousSince: Date | null;
}

/** Reads `?days=`. Anything but the choices on the page means 30 days. */
export function parsePeriod(daysParam: string | undefined, now: Date): Period {
    const value = daysParam && PERIODS.includes(daysParam) ? daysParam : '30';
    if (value === 'all') return { days: null, since: new Date(0), previousSince: null };
    const days = Number(value);
    return { days, since: new Date(now.getTime() - days * DAY), previousSince: new Date(now.getTime() - 2 * days * DAY) };
}

interface Scope {
    agentIds: string[];
    clientId?: string;
}

function add(a: Performance, b: Performance): Performance {
    const sum = { ...a };
    for (const key of Object.keys(sum) as (keyof Performance)[]) sum[key] += b[key];
    return sum;
}

export async function loadPerformance(
    supabase: SupabaseClient,
    { agentIds, clientId, period }: Scope & { period: Period },
): Promise<{ current: Performance; previous: Performance | null; byClient: ClientPerformance[] }> {
    const byClient = new Map<string | null, ClientPerformance>();
    let current = NO_CALLS;
    let previous = NO_CALLS;

    if (agentIds.length > 0) {
        const { data, error } = await supabase.rpc('get_client_performance', {
            p_agent_ids: agentIds,
            p_since: period.since.toISOString(),
            p_previous_since: period.previousSince?.toISOString() ?? null,
            p_client_id: clientId ?? null,
        });
        // Shown as an error: zeros would look like real numbers
        if (error) throw new Error(`Failed to load call totals (${error.code})`);

        for (const row of (data ?? []) as Record<string, string | number | null>[]) {
            const totals: Performance = {
                calls: Number(row.calls),
                completed: Number(row.completed),
                seconds: Number(row.seconds),
                costCents: Number(row.cost_cents),
                analyzed: Number(row.analyzed),
                booked: Number(row.booked),
                scored: Number(row.scored),
                scoreTotal: Number(row.score_total),
            };
            const id = row.client_id as string | null;
            const client = byClient.get(id) ?? { clientId: id, current: NO_CALLS, previous: NO_CALLS };
            if (row.period === 'current') {
                client.current = totals;
                current = add(current, totals);
            } else {
                client.previous = totals;
                previous = add(previous, totals);
            }
            byClient.set(id, client);
        }
    }

    return { current, previous: period.previousSince ? previous : null, byClient: [...byClient.values()] };
}

/** Calls per agent, busiest first. */
export async function loadCallsByAgent(
    supabase: SupabaseClient,
    { agents, clientId, period, now }: { agents: { id: string; name: string }[]; clientId?: string; period: Period; now: Date },
): Promise<{ id: string; name: string; calls: number }[]> {
    if (agents.length === 0) return [];
    const { data, error } = await supabase.rpc('get_analytics_by_agent', {
        p_agent_ids: agents.map((a) => a.id),
        p_since: period.since.toISOString(),
        p_until: now.toISOString(),
        ...(clientId ? { p_client_id: clientId } : {}),
    });
    if (error) throw new Error(`Failed to load calls per agent (${error.code})`);
    const names = new Map(agents.map((a) => [a.id, a.name]));
    return ((data ?? []) as { agent_id: string; call_count: number }[])
        .map((row) => ({ id: row.agent_id, name: names.get(row.agent_id) ?? 'Unknown', calls: Number(row.call_count) }))
        .sort((a, b) => b.calls - a.calls);
}

/** Calls per day in the agency's timezone, with a zero for days without calls. */
export async function loadDailyCalls(
    supabase: SupabaseClient,
    { agentIds, clientId, period, timeZone, now }: Scope & { period: Period; timeZone: string; now: Date },
): Promise<{ date: string; count: number }[]> {
    const counts = new Map<string, number>();
    if (agentIds.length > 0) {
        const { data, error } = await supabase.rpc('get_call_volume_by_day', {
            p_agent_ids: agentIds,
            p_since: period.since.toISOString(),
            p_until: now.toISOString(),
            ...(clientId ? { p_client_id: clientId } : {}),
            p_timezone: timeZone,
        });
        if (error) throw new Error(`Failed to load calls per day (${error.code})`);
        for (const row of (data ?? []) as { call_date: string; call_count: number }[]) {
            counts.set(String(row.call_date).slice(0, 10), Number(row.call_count));
        }
    }

    // en-CA formats as YYYY-MM-DD
    const dayIn = (date: Date) => new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date);
    const today = dayIn(now);
    const first = period.days
        ? dayIn(period.since)
        : [...counts.keys()].sort()[0] ?? dayIn(new Date(now.getTime() - 30 * DAY));

    const days: { date: string; count: number }[] = [];
    // Calendar days, stepped in UTC so a clock change can't skip or repeat one
    for (let t = Date.parse(first); t <= Date.parse(today); t += DAY) {
        const date = new Date(t).toISOString().slice(0, 10);
        days.push({ date, count: counts.get(date) ?? 0 });
    }
    return days;
}
