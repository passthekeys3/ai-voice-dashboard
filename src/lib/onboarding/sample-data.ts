import type { Performance } from '@/lib/analytics/performance';
import type { Call } from '@/types';

/**
 * Fictional data for the dashboard preview shown to admins who skipped
 * onboarding and have no provider key. Never written to the database.
 */

export type SampleCall = Call & { agents: { name: string; provider: string } };

export interface SampleDashboardData {
    stats: Performance;
    callVolume: { date: string; count: number }[];
    recentCalls: SampleCall[];
}

const DAYS = 30;
const MS_PER_MIN = 60 * 1000;
const AVG_SECONDS_PER_CALL = 204;
const CENTS_PER_MINUTE = 9;

// Fixed weekday-shaped pattern (Sun..Sat), plus a small fixed ripple. No randomness.
const WEEKDAY_BASE = [9, 21, 26, 24, 27, 22, 11];
const RIPPLE = [0, 3, -2, 4, 1, -3, 2, 5, -1, 2, 0, -2, 3];

function dateKey(now: Date, timeZone: string): string {
    // en-CA formats as YYYY-MM-DD
    return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(now);
}

export function getSampleDashboardData(now: Date, timeZone: string = 'UTC'): SampleDashboardData {
    const [y, m, d] = dateKey(now, timeZone).split('-').map(Number);
    const todayUtc = Date.UTC(y, m - 1, d);

    const callVolume: { date: string; count: number }[] = [];
    for (let i = DAYS - 1; i >= 0; i--) {
        const day = new Date(todayUtc - i * 24 * 60 * MS_PER_MIN);
        const weekday = day.getUTCDay();
        const index = DAYS - 1 - i;
        const count = Math.max(6, WEEKDAY_BASE[weekday] + RIPPLE[index % RIPPLE.length]);
        callVolume.push({ date: day.toISOString().slice(0, 10), count });
    }

    const totalCalls = callVolume.reduce((sum, row) => sum + row.count, 0);
    const seconds = totalCalls * AVG_SECONDS_PER_CALL;
    const stats: Performance = {
        calls: totalCalls,
        completed: Math.round(totalCalls * 0.92),
        seconds,
        costCents: Math.round((seconds / 60) * CENTS_PER_MINUTE),
        analyzed: totalCalls,
        booked: Math.round(totalCalls * 0.24),
        scored: totalCalls,
        scoreTotal: totalCalls * 82,
    };

    const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * MS_PER_MIN).toISOString();

    const base = {
        client_id: 'sample-client',
        clients: { name: 'Sample Dental' },
        provider: 'retell' as const,
    };

    const recentCalls: SampleCall[] = [
        {
            ...base,
            id: 'sample-call-1',
            agent_id: 'sample-agent-1',
            external_id: 'sample-ext-1',
            status: 'completed',
            direction: 'inbound',
            duration_seconds: 204,
            cost_cents: 31,
            from_number: '+1 (415) 555-0142',
            to_number: '+1 (415) 555-0100',
            started_at: at(18),
            created_at: at(18),
            call_score: 88,
            metadata: { ai_analysis: { call_outcome: 'appointment_booked' } },
            agents: { name: 'Sample Receptionist', provider: 'retell' },
        },
        {
            ...base,
            id: 'sample-call-2',
            agent_id: 'sample-agent-2',
            external_id: 'sample-ext-2',
            status: 'completed',
            direction: 'outbound',
            duration_seconds: 261,
            cost_cents: 39,
            from_number: '+1 (415) 555-0101',
            to_number: '+1 (415) 555-0167',
            started_at: at(95),
            created_at: at(95),
            call_score: 71,
            metadata: { ai_analysis: { call_outcome: 'callback_requested' } },
            agents: { name: 'Sample Appointment Setter', provider: 'retell' },
        },
        {
            ...base,
            id: 'sample-call-3',
            agent_id: 'sample-agent-1',
            external_id: 'sample-ext-3',
            status: 'failed',
            direction: 'inbound',
            duration_seconds: 12,
            cost_cents: 2,
            from_number: '+1 (415) 555-0178',
            to_number: '+1 (415) 555-0100',
            started_at: at(240),
            created_at: at(240),
            agents: { name: 'Sample Receptionist', provider: 'retell' },
        },
        {
            ...base,
            id: 'sample-call-4',
            agent_id: 'sample-agent-2',
            external_id: 'sample-ext-4',
            status: 'completed',
            direction: 'outbound',
            duration_seconds: 342,
            cost_cents: 51,
            from_number: '+1 (415) 555-0101',
            to_number: '+1 (415) 555-0133',
            started_at: at(1500),
            created_at: at(1500),
            call_score: 91,
            metadata: { ai_analysis: { call_outcome: 'appointment_booked' } },
            agents: { name: 'Sample Appointment Setter', provider: 'retell' },
        },
        {
            ...base,
            id: 'sample-call-5',
            agent_id: 'sample-agent-1',
            external_id: 'sample-ext-5',
            status: 'completed',
            direction: 'inbound',
            duration_seconds: 176,
            cost_cents: 26,
            from_number: '+1 (415) 555-0189',
            to_number: '+1 (415) 555-0100',
            started_at: at(1710),
            created_at: at(1710),
            call_score: 78,
            metadata: { ai_analysis: { call_outcome: 'info_requested' } },
            agents: { name: 'Sample Receptionist', provider: 'retell' },
        },
    ];

    return {
        stats,
        callVolume,
        recentCalls,
    };
}
