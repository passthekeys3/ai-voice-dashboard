-- Stop signed-in users changing fields that decide what they can access or what they pay.
--
-- The UPDATE policies from 002 check WHICH row a user may edit, not which columns, and any
-- signed-in user can call the REST API directly with their own session. That let:
--   * any user (client logins included) change their own profiles.role / agency_id / client_id
--   * agency staff change their agency's plan, platform fee, Stripe ids and domain_verified
--
-- profiles: users may still edit their own name and avatar, nothing else.
-- agencies: read-only for users; the app writes this table with the service role after its
--           own checks. DEPLOY THE APP FIRST: older code writes agencies with the user's session.

revoke insert, update, delete on table profiles from anon, authenticated;
grant update (full_name, avatar_url) on table profiles to authenticated;

revoke insert, update, delete on table agencies from anon, authenticated;
drop policy if exists "Agency admins can update their agency" on agencies;
