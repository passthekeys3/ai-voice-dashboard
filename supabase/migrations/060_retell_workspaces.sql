-- Pre-made Retell workspaces that BuildVoiceAI owns and hands to customers whose calls
-- run on our account. Each customer gets their own, and a used one is never handed to
-- somebody else. Only the server (service role) can use this. Safe to run again.

create table if not exists public.retell_workspaces (
    id uuid primary key default gen_random_uuid(),
    label text not null,
    encrypted_key text not null,
    key_hash text not null unique,     -- SHA-256 of the key, to refuse adding one twice
    last4 text not null,
    status text not null default 'available' check (status in ('available', 'assigned', 'retired')),
    -- Stays 'assigned' with no agency when the customer's account is deleted
    agency_id uuid references public.agencies(id) on delete set null,
    assigned_at timestamptz,
    created_at timestamptz not null default now()
);
create unique index if not exists retell_workspaces_one_per_agency
    on public.retell_workspaces (agency_id) where status = 'assigned';
alter table public.retell_workspaces enable row level security;
revoke all on table public.retell_workspaces from anon, authenticated;

-- Give an agency the oldest available workspace, or return the one it already has.
-- No row means none are left (or there is no such agency).
create or replace function public.assign_retell_workspace(p_agency_id uuid)
returns table (workspace_id uuid, is_new boolean)
language plpgsql
set search_path = ''
as $$
declare
    v_id uuid;
begin
    -- One at a time per agency, so two requests cannot take two workspaces
    perform 1 from public.agencies a where a.id = p_agency_id for update;
    if not found then return; end if;

    select w.id into v_id from public.retell_workspaces w
    where w.agency_id = p_agency_id and w.status = 'assigned';
    if found then return query select v_id, false; return; end if;

    select w.id into v_id from public.retell_workspaces w
    where w.status = 'available'
    order by w.created_at, w.id
    limit 1
    for update skip locked;
    if not found then return; end if;

    update public.retell_workspaces w
    set status = 'assigned', agency_id = p_agency_id, assigned_at = now()
    where w.id = v_id;
    return query select v_id, true;
end;
$$;
revoke execute on function public.assign_retell_workspace(uuid) from public, anon, authenticated;
grant execute on function public.assign_retell_workspace(uuid) to service_role;
