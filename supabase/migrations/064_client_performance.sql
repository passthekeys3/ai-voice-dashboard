-- Totals per client for a period and the one before it, for the dashboard and analytics pages.
-- One row per period and client; calls without a client come back with a null client_id.
-- Runs as the caller, so row-level security still decides which calls are counted.
-- APPLY BEFORE deploying the app version that calls it.

create or replace function public.get_client_performance(
    p_agent_ids uuid[],
    p_since timestamptz,
    p_previous_since timestamptz default null,
    p_client_id uuid default null
)
returns table(
    period text,
    client_id uuid,
    calls bigint,
    completed bigint,
    seconds bigint,
    cost_cents bigint,
    analyzed bigint,
    booked bigint,
    scored bigint,
    score_total bigint
)
language sql stable security invoker
set search_path = public
as $$
    select
        case when c.started_at >= p_since then 'current' else 'previous' end,
        c.client_id,
        count(*),
        count(*) filter (where c.status = 'completed'),
        coalesce(sum(c.duration_seconds), 0)::bigint,
        coalesce(sum(c.cost_cents), 0)::bigint,
        count(c.metadata #>> '{ai_analysis,call_outcome}'),
        count(*) filter (where c.metadata #>> '{ai_analysis,call_outcome}' = 'appointment_booked'),
        count(c.call_score),
        coalesce(sum(c.call_score), 0)::bigint
    from calls c
    where c.agent_id = any(p_agent_ids)
      and c.started_at >= coalesce(p_previous_since, p_since)
      and (p_client_id is null or c.client_id = p_client_id)
    group by 1, 2;
$$;

revoke execute on function public.get_client_performance(uuid[], timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.get_client_performance(uuid[], timestamptz, timestamptz, uuid) to authenticated, service_role;
