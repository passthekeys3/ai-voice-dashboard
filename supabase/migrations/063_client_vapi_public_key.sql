-- 034 added this to agencies only, but a client can have its own Vapi account too, and the
-- client's API key form already has a field for it. Browser test calls need the public key of
-- the same account as the private one.
alter table public.clients add column if not exists vapi_public_key text;
