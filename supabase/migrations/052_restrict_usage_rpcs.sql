-- increment_usage and increment_ai_analysis_count are SECURITY DEFINER and do no caller
-- checks, but they were executable by the public anon role through /rest/v1/rpc/*.
-- Anyone holding the (public) anon key could change any client's usage and billing numbers.
-- Only the server (service role, from the webhook handler) calls them, so restrict EXECUTE.

revoke execute on function public.increment_usage(uuid, date, date, integer, numeric, integer)
    from public, anon, authenticated;
revoke execute on function public.increment_ai_analysis_count(uuid)
    from public, anon, authenticated;

grant execute on function public.increment_usage(uuid, date, date, integer, numeric, integer)
    to service_role;
grant execute on function public.increment_ai_analysis_count(uuid)
    to service_role;
