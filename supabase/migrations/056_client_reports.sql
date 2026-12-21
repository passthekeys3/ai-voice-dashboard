-- Monthly client report email
--
-- An agency can switch on a monthly email report per client. On the first days of each month
-- the cron job (/api/cron/client-reports) emails every enabled client's recipients a
-- white-labelled summary of the previous calendar month (UTC). It is off by default; the agency
-- opts in per client.
--
-- clients.report_enabled     the agency turned the monthly report on for this client
-- clients.report_recipients  lower-cased addresses that receive it (max 10, enforced by the app).
--                            A recipient who clicks "Unsubscribe" in an email is removed from here.
--
-- client_report_sends records one row per (client, month) so a month is never sent twice, even
-- if the cron runs again or two runs overlap:
--   'sending'           claimed by a run that is building / sending the emails. If every send
--                       fails the app deletes the row so the next day's run retries.
--   'sent'              at least one recipient was emailed
--   'skipped_no_calls'  the client had no calls that month, so nothing was sent
--
-- Access: the cron and API routes write this table with the service role. The RLS policy below
-- lets signed-in agency staff read their own agency's rows. There are no insert/update/delete
-- policies, so nobody can change them through PostgREST with a user session.

alter table clients
    add column if not exists report_enabled boolean not null default false,
    add column if not exists report_recipients text[] not null default '{}';

create table if not exists client_report_sends (
    id uuid primary key default gen_random_uuid(),
    client_id uuid not null references clients(id) on delete cascade,
    agency_id uuid not null references agencies(id) on delete cascade,
    period_start date not null,
    status text not null check (status in ('sending', 'sent', 'skipped_no_calls')),
    recipient_count int not null default 0,
    sent_count int not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (client_id, period_start)
);

create index if not exists idx_client_report_sends_agency_created
    on client_report_sends (agency_id, created_at desc);

alter table client_report_sends enable row level security;

drop policy if exists "Agency staff read their client report sends" on client_report_sends;
create policy "Agency staff read their client report sends"
    on client_report_sends for select
    using (agency_id in (
        select agency_id from profiles
        where id = auth.uid() and role in ('agency_admin', 'agency_member')
    ));
