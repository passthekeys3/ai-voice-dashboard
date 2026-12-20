-- Custom KPIs
--
-- Agencies define their own metrics (e.g. "Appointments booked", "Qualified-lead rate",
-- "Avg. lead score of long calls") that show on the Analytics page. A KPI is a small,
-- declarative definition: a metric (count / percentage / average / sum), an optional
-- numeric field, and filters that select which calls it counts. The app evaluates
-- definitions against calls; no user-supplied SQL or code is ever stored or executed.
--
-- client_id NULL  = agency-wide KPI, shown for every client (and the agency view)
-- client_id set   = shown only for that client
--
-- Access: the app reads and writes this table with the service role after its own
-- agency/role checks. The RLS policies below also let signed-in agency staff manage
-- their own agency's KPIs directly, and stop anyone attaching a KPI to another
-- agency's client. Client users have no policy, so they cannot read definitions
-- through PostgREST.

create table if not exists custom_kpis (
    id uuid primary key default gen_random_uuid(),
    agency_id uuid not null references agencies(id) on delete cascade,
    client_id uuid references clients(id) on delete cascade,
    name text not null check (char_length(name) between 1 and 60),
    description text check (description is null or char_length(description) <= 200),
    metric text not null check (metric in ('count', 'percentage', 'average', 'sum')),
    field text check (field in ('duration_minutes', 'cost', 'call_score', 'lead_score', 'conversion_score')),
    filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
    position integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- average and sum need a field to work on; count and percentage must not have one
    constraint custom_kpis_field_matches_metric
        check ((metric in ('average', 'sum')) = (field is not null))
);

create index if not exists idx_custom_kpis_agency_client on custom_kpis (agency_id, client_id);
create index if not exists idx_custom_kpis_client on custom_kpis (client_id) where client_id is not null;

alter table custom_kpis enable row level security;

drop policy if exists "Agency staff manage their custom KPIs" on custom_kpis;
create policy "Agency staff manage their custom KPIs"
    on custom_kpis for all
    using (agency_id in (
        select agency_id from profiles
        where id = auth.uid() and role in ('agency_admin', 'agency_member')
    ))
    with check (
        agency_id in (
            select agency_id from profiles
            where id = auth.uid() and role in ('agency_admin', 'agency_member')
        )
        and (
            client_id is null
            or client_id in (select id from clients where agency_id = custom_kpis.agency_id)
        )
    );

drop trigger if exists custom_kpis_updated_at on custom_kpis;
create trigger custom_kpis_updated_at
    before update on custom_kpis
    for each row execute function update_updated_at();
