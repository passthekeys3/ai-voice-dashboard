-- The trial-expiry cron sets agencies.subscription_status = 'expired' when a
-- trial ends, but the subscription_status enum (migration 014) never had that
-- value, so every run failed with 22P02 and ended trials stayed 'trialing'
-- (which still grants full access). Add the missing value.
ALTER TYPE subscription_status ADD VALUE IF NOT EXISTS 'expired';
