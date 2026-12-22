-- Shared counters for the rate limits that protect money or email, so they hold across
-- servers and restarts. Only the server (service role) can use them. Safe to run again.

create table if not exists public.rate_limits (
    key text primary key,          -- SHA-256 of the limit's name, so no IPs or emails are stored
    count integer not null,
    expires_at timestamptz not null
);
alter table public.rate_limits enable row level security;
revoke all on table public.rate_limits from anon, authenticated;

create or replace function public.check_rate_limit(p_key text, p_window_seconds integer)
returns table (hits integer, reset_seconds integer)
language sql
set search_path = ''
as $$
    insert into public.rate_limits as r (key, count, expires_at)
    values (p_key, 1, now() + make_interval(secs => p_window_seconds))
    on conflict (key) do update set
        count = case when r.expires_at <= now() then 1 else r.count + 1 end,
        expires_at = case when r.expires_at <= now() then excluded.expires_at else r.expires_at end
    returning r.count, greatest(1, ceil(extract(epoch from r.expires_at - now()))::integer);
$$;
revoke execute on function public.check_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit(text, integer) to service_role;
