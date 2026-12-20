-- Do-not-call list
--
-- An agency-wide list of phone numbers that must never be dialed. A number on the list is
-- blocked for all of the agency's clients and agents, whichever way the call is started
-- (campaigns, scheduled calls, CRM/API triggers, Bland test calls). The app checks the list
-- immediately before it places each call and fails closed: if the list cannot be read,
-- the call is not placed.
--
-- source: 'manual'       typed in by agency staff
--         'import'       pasted or uploaded as a list
--         'call_request' added automatically when the person asked not to be called on a call
--                        (call_external_id is the provider's id for that call, reason holds
--                        the phrase that matched)
--
-- This is the agency's own list. It does not check any national or state registry.
--
-- Access: the app reads and writes this table with the signed-in user's session after its own
-- agency/role checks, and the cron and webhook code use the service role. The RLS policy
-- below also lets signed-in agency staff manage their own agency's list directly. Client
-- users have no policy, so they cannot read or change the list through PostgREST.

create table if not exists do_not_call_numbers (
    id uuid primary key default gen_random_uuid(),
    agency_id uuid not null references agencies(id) on delete cascade,
    phone text not null check (phone ~ '^\+[1-9][0-9]{6,14}$'),
    source text not null check (source in ('manual', 'import', 'call_request')),
    reason text check (reason is null or char_length(reason) <= 200),
    call_external_id text,
    created_by uuid references profiles(id) on delete set null,
    created_at timestamptz not null default now(),
    -- a full (not partial) unique constraint so INSERT ... ON CONFLICT (agency_id, phone) works
    constraint do_not_call_numbers_agency_phone_key unique (agency_id, phone)
);

create index if not exists idx_do_not_call_numbers_agency_created
    on do_not_call_numbers (agency_id, created_at desc);

alter table do_not_call_numbers enable row level security;

drop policy if exists "Agency staff manage their do-not-call list" on do_not_call_numbers;
create policy "Agency staff manage their do-not-call list"
    on do_not_call_numbers for all
    using (agency_id in (
        select agency_id from profiles
        where id = auth.uid() and role in ('agency_admin', 'agency_member')
    ))
    with check (agency_id in (
        select agency_id from profiles
        where id = auth.uid() and role in ('agency_admin', 'agency_member')
    ));
