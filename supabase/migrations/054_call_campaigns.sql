-- Outbound call campaigns
--
-- A campaign is a named batch of outbound calls to an uploaded contact list.
-- Each contact becomes one row in scheduled_calls (campaign_id set), so the
-- existing scheduler (/api/cron/process-scheduled-calls) dials them, with its
-- calling-window, retry and subscription checks. Calls are staggered at
-- creation so a campaign dials calls_per_batch contacts per 5-minute run.
--
-- Pausing moves a campaign's pending calls to 'paused' (the scheduler only
-- picks up 'pending'); resuming moves them back and re-staggers from now.
--
-- Also adds scheduled_calls.from_number_id: the outbound caller ID. Retell
-- requires from_number and Vapi requires phoneNumberId, so the scheduler now
-- sends the chosen number, or the agent's assigned outbound number.

CREATE TABLE IF NOT EXISTS call_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agency_id UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    agent_id UUID NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    from_number_id UUID REFERENCES phone_numbers(id) ON DELETE SET NULL,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'paused', 'cancelled')),
    calls_per_batch INT NOT NULL DEFAULT 10 CHECK (calls_per_batch BETWEEN 1 AND 50),
    total_contacts INT NOT NULL DEFAULT 0,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_call_campaigns_agency ON call_campaigns(agency_id, created_at DESC);

ALTER TABLE call_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Agency members can view campaigns" ON call_campaigns;
CREATE POLICY "Agency members can view campaigns"
    ON call_campaigns FOR SELECT
    USING (agency_id IN (
        SELECT agency_id FROM profiles WHERE id = auth.uid()
    ));

DROP POLICY IF EXISTS "Agency admins can manage campaigns" ON call_campaigns;
CREATE POLICY "Agency admins can manage campaigns"
    ON call_campaigns FOR ALL
    USING (agency_id IN (
        SELECT agency_id FROM profiles WHERE id = auth.uid() AND role IN ('agency_admin', 'agency_member')
    ))
    WITH CHECK (agency_id IN (
        SELECT agency_id FROM profiles WHERE id = auth.uid() AND role IN ('agency_admin', 'agency_member')
    ));

ALTER TABLE scheduled_calls
    ADD COLUMN IF NOT EXISTS campaign_id UUID REFERENCES call_campaigns(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS from_number_id UUID REFERENCES phone_numbers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_calls_campaign
    ON scheduled_calls(campaign_id, status) WHERE campaign_id IS NOT NULL;

-- Per-status call counts for a set of campaigns. SECURITY INVOKER, so RLS on
-- scheduled_calls limits the rows to the caller's agency.
CREATE OR REPLACE FUNCTION campaign_call_counts(p_campaign_ids UUID[])
RETURNS TABLE(campaign_id UUID, status TEXT, n BIGINT)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public
AS $$
    SELECT sc.campaign_id, sc.status, count(*)
    FROM scheduled_calls sc
    WHERE sc.campaign_id = ANY(p_campaign_ids)
    GROUP BY sc.campaign_id, sc.status;
$$;

COMMENT ON TABLE call_campaigns IS 'Outbound call campaigns; each contact is a scheduled_calls row with campaign_id';
COMMENT ON COLUMN scheduled_calls.from_number_id IS 'Caller ID for outbound dialing; falls back to the agent''s outbound number';
