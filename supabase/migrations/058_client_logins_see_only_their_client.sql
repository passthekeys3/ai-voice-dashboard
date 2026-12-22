-- Client logins could read their whole agency through the REST API: every client, agent and
-- call, plus the agency row with its provider keys. The "agency users" SELECT policies only
-- compared agency_id, and client logins have the agency's id on their profile too.
--
-- Now those policies require an agency role. Client logins keep what belongs to their own
-- client (agents, calls, usage: existing "Client users ..." policies; phone numbers and
-- scheduled calls: added below). The agencies and clients rows hold provider keys and
-- integration tokens, so client logins no longer read them directly at all; the app loads
-- them on the server. DEPLOY THE APP FIRST: older code reads both with the user's session.
--
-- (select fn()) lets Postgres run the check once per query instead of once per row.

-- agencies, clients
drop policy if exists "Users can view their agency" on agencies;
drop policy if exists "Agency staff can view their agency" on agencies;
create policy "Agency staff can view their agency" on agencies for select
    using (id = (select get_user_agency_id()) and (select is_agency_admin()));

drop policy if exists "Agency users can view clients" on clients;
drop policy if exists "Client users can view their client" on clients;
drop policy if exists "Agency staff can view clients" on clients;
create policy "Agency staff can view clients" on clients for select
    using (agency_id = (select get_user_agency_id()) and (select is_agency_admin()));

-- agents, calls, usage
drop policy if exists "Agency users can view agents" on agents;
drop policy if exists "Agency staff can view agents" on agents;
create policy "Agency staff can view agents" on agents for select
    using (agency_id = (select get_user_agency_id()) and (select is_agency_admin()));

drop policy if exists "Agency users can view calls" on calls;
drop policy if exists "Agency staff can view calls" on calls;
create policy "Agency staff can view calls" on calls for select
    using ((select is_agency_admin()) and exists (
        select 1 from agents
        where agents.id = calls.agent_id and agents.agency_id = (select get_user_agency_id())
    ));

drop policy if exists "Agency users can view usage" on usage;
drop policy if exists "Agency staff can view usage" on usage;
create policy "Agency staff can view usage" on usage for select
    using ((select is_agency_admin()) and exists (
        select 1 from clients
        where clients.id = usage.client_id and clients.agency_id = (select get_user_agency_id())
    ));

-- phone numbers, scheduled calls: staff already have their own "manage" policies
drop policy if exists "Agency members can view phone numbers" on phone_numbers;
drop policy if exists "Client users can view their phone numbers" on phone_numbers;
create policy "Client users can view their phone numbers" on phone_numbers for select
    using (agent_id in (select id from agents where client_id = (select get_user_client_id())));

drop policy if exists "Agency members can view scheduled calls" on scheduled_calls;
drop policy if exists "Client users can view their scheduled calls" on scheduled_calls;
create policy "Client users can view their scheduled calls" on scheduled_calls for select
    using (agent_id in (select id from agents where client_id = (select get_user_client_id())));

-- staff-only features; staff already have their own "manage" policies
drop policy if exists "Agency users can view knowledge bases" on knowledge_bases;
do $$ begin
    -- from 004; not present in every environment
    if to_regclass('public.knowledge_base_sources') is not null then
        execute 'drop policy if exists "Agency users can view knowledge base sources" on knowledge_base_sources';
    end if;
end $$;
drop policy if exists "Agency members can view campaigns" on call_campaigns;
drop policy if exists "Agency members can view test suites" on test_suites;
drop policy if exists "Agency members can view test cases" on test_cases;
drop policy if exists "Agency members can view test runs" on test_runs;
drop policy if exists "Agency members can view test results" on test_results;

drop policy if exists "Agency members can view personas" on test_personas;
drop policy if exists "Agency staff can view personas" on test_personas;
create policy "Agency staff can view personas" on test_personas for select
    using ((select is_agency_admin()) and (is_preset or agency_id = (select get_user_agency_id())));

-- logs
drop policy if exists "Agency members can view trigger logs" on ghl_trigger_log;
drop policy if exists "Agency staff can view trigger logs" on ghl_trigger_log;
create policy "Agency staff can view trigger logs" on ghl_trigger_log for select
    using (agency_id = (select get_user_agency_id()) and (select is_agency_admin()));

drop policy if exists "Agency members can view hubspot trigger logs" on hubspot_trigger_log;
drop policy if exists "Agency staff can view hubspot trigger logs" on hubspot_trigger_log;
create policy "Agency staff can view hubspot trigger logs" on hubspot_trigger_log for select
    using (agency_id = (select get_user_agency_id()) and (select is_agency_admin()));

drop policy if exists "Agency members can view workflow execution logs" on workflow_execution_log;
drop policy if exists "Agency staff can view workflow execution logs" on workflow_execution_log;
create policy "Agency staff can view workflow execution logs" on workflow_execution_log for select
    using (agency_id = (select get_user_agency_id()) and (select is_agency_admin()));

-- The access checks above run with elevated rights, so pin where they look up tables.
alter function get_user_profile() set search_path = public;
alter function get_user_agency_id() set search_path = public;
alter function get_user_client_id() set search_path = public;
alter function is_agency_admin() set search_path = public;
