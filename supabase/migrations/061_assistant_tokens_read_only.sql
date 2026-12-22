-- Limit what an AI assistant's access token can do when it is used directly on the database API.
-- APPLY BEFORE turning on Supabase's OAuth server.
--
-- An assistant that a user connects gets a normal access token for that user. Supabase has no
-- scopes that restrict data, so without this the token could also delete clients, start
-- campaigns or read stored provider keys through the REST API, skipping our MCP tools.
--
-- These tokens carry a client_id claim; dashboard sessions do not, so nothing changes for them.
-- With one, a user can only read the tables below, and only the rows they can already see.
-- The MCP server makes its changes with the service role, after its own checks.
--
-- New tables need the same policy: call restrict_assistant_access() again after adding one.

create or replace function is_assistant_token() returns boolean
    language sql stable
    set search_path = ''
as $$
    select coalesce(auth.jwt() ->> 'client_id', '') <> ''
$$;

create or replace function restrict_assistant_access() returns void
    language plpgsql
    set search_path = ''
as $$
declare
    readable constant text[] := array[
        'agents', 'calls', 'phone_numbers', 'call_campaigns', 'scheduled_calls',
        'profiles'  -- the access rules of the tables above look up the user's own profile
    ];
    t text;
    command text;
begin
    for t in
        select c.relname from pg_catalog.pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relrowsecurity
    loop
        foreach command in array array['select', 'insert', 'update', 'delete'] loop
            execute format('drop policy if exists %I on public.%I', 'Assistants cannot ' || command, t);
            continue when command = 'select' and t = any (readable);
            execute format(
                'create policy %I on public.%I as restrictive for %s to authenticated %s ((select not public.is_assistant_token()))',
                'Assistants cannot ' || command, t, command,
                case when command = 'insert' then 'with check' else 'using' end
            );
        end loop;
    end loop;
end
$$;

revoke execute on function restrict_assistant_access() from public, anon, authenticated;

select restrict_assistant_access();
