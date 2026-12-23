-- Client logins could read every column of their own calls straight from the REST API or a
-- Realtime subscription, including the cost, transcript or recording their agency switched off.
-- Row-level security can't hide columns, so client logins no longer read the table directly:
-- the app reads for them and removes what they may not see (src/lib/calls/client-view.ts).
-- DEPLOY THE APP FIRST: older code reads calls with the client's own session.

drop policy if exists "Client users can view their calls" on calls;
