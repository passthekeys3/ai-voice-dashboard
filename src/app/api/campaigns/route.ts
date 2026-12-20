import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { isValidUuid, safeParseJson } from '@/lib/validation';
import { detectTimezone } from '@/lib/timezone/detector';
import {
    cleanContacts,
    planCallTimes,
    campaignDisplayStatus,
    DEFAULT_CALLS_PER_BATCH,
    MAX_CALLS_PER_BATCH,
    MAX_CAMPAIGN_CONTACTS,
} from '@/lib/campaigns/contacts';
import { loadCampaignCounts } from '@/lib/campaigns/server';
import { findBlockedNumbers, DNC_LOOKUP_FAILED_MESSAGE } from '@/lib/dnc/list';

const INSERT_CHUNK = 500;
/** Furthest ahead a campaign may start; the scheduler skips calls 36h late, not early. */
const MAX_START_AHEAD_MS = 60 * 24 * 60 * 60 * 1000;

// GET /api/campaigns - List the agency's campaigns with progress counts
export async function GET() {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'outbound_campaigns', user.agency.beta_ends_at);
        if (tierError) return NextResponse.json({ error: tierError }, { status: 403 });

        const supabase = await createClient();
        const { data: campaigns, error } = await supabase
            .from('call_campaigns')
            .select('*, agent:agents(name)')
            .eq('agency_id', user.agency.id)
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) {
            console.error('Campaign list error:', error.code);
            return NextResponse.json({ error: 'Failed to fetch campaigns' }, { status: 500 });
        }

        const counts = await loadCampaignCounts(supabase, (campaigns ?? []).map((c) => c.id));
        return NextResponse.json({
            data: (campaigns ?? []).map((c) => ({
                ...c,
                counts: counts[c.id],
                display_status: campaignDisplayStatus(c.status, counts[c.id], c.starts_at),
            })),
        });
    } catch (error) {
        console.error('Error listing campaigns:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// POST /api/campaigns - Create a campaign and schedule one call per contact
export async function POST(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        if (!isAgencyAdmin(user)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

        const tierError = checkFeatureAccess(user.agency.subscription_price_id, user.agency.subscription_status, 'outbound_campaigns', user.agency.beta_ends_at);
        if (tierError) return NextResponse.json({ error: tierError }, { status: 403 });

        const bodyOrError = await safeParseJson(request);
        if (bodyOrError instanceof NextResponse) return bodyOrError;
        const body = bodyOrError as Record<string, unknown>;

        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 120) {
            return NextResponse.json({ error: 'Campaign name is required (120 characters max)' }, { status: 400 });
        }

        const agentId = body.agent_id;
        if (typeof agentId !== 'string' || !isValidUuid(agentId)) {
            return NextResponse.json({ error: 'A valid agent is required' }, { status: 400 });
        }

        const fromNumberId = body.from_number_id ?? null;
        if (fromNumberId !== null && (typeof fromNumberId !== 'string' || !isValidUuid(fromNumberId))) {
            return NextResponse.json({ error: 'Invalid phone number' }, { status: 400 });
        }

        if (body.consent_confirmed !== true) {
            return NextResponse.json({
                error: 'Confirm that every contact agreed to be called before starting a campaign',
            }, { status: 400 });
        }

        const perBatchRaw = body.calls_per_batch ?? DEFAULT_CALLS_PER_BATCH;
        const callsPerBatch = Number(perBatchRaw);
        if (!Number.isInteger(callsPerBatch) || callsPerBatch < 1 || callsPerBatch > MAX_CALLS_PER_BATCH) {
            return NextResponse.json({ error: `Calls per batch must be between 1 and ${MAX_CALLS_PER_BATCH}` }, { status: 400 });
        }

        const now = new Date();
        let startsAt = now;
        if (body.starts_at !== undefined && body.starts_at !== null && body.starts_at !== '') {
            const parsed = new Date(String(body.starts_at));
            if (Number.isNaN(parsed.getTime())) {
                return NextResponse.json({ error: 'Invalid start time' }, { status: 400 });
            }
            if (parsed.getTime() > now.getTime() + MAX_START_AHEAD_MS) {
                return NextResponse.json({ error: 'Start time must be within 60 days' }, { status: 400 });
            }
            startsAt = parsed < now ? now : parsed;
        }

        if (!Array.isArray(body.contacts) || body.contacts.length === 0) {
            return NextResponse.json({ error: 'Add at least one contact' }, { status: 400 });
        }
        if (body.contacts.length > MAX_CAMPAIGN_CONTACTS * 2) {
            return NextResponse.json({ error: `Up to ${MAX_CAMPAIGN_CONTACTS} contacts per campaign` }, { status: 400 });
        }
        const cleaned = cleanContacts(body.contacts as { phone?: unknown; name?: unknown; variables?: unknown }[]);
        if (cleaned.contacts.length === 0) {
            return NextResponse.json({ error: 'None of the contacts has a valid phone number', issues: cleaned.issues.slice(0, 20) }, { status: 400 });
        }
        if (cleaned.truncated > 0) {
            return NextResponse.json({ error: `Up to ${MAX_CAMPAIGN_CONTACTS} contacts per campaign` }, { status: 400 });
        }

        const supabase = await createClient();

        const { data: agent } = await supabase
            .from('agents')
            .select('id, provider')
            .eq('id', agentId)
            .eq('agency_id', user.agency.id)
            .single();
        if (!agent) return NextResponse.json({ error: 'Agent not found' }, { status: 404 });
        if (agent.provider === 'elevenlabs') {
            return NextResponse.json({ error: 'ElevenLabs agents cannot place outbound calls' }, { status: 400 });
        }

        // Caller ID: the picked number, or one assigned to the agent
        const { data: numbers } = await supabase
            .from('phone_numbers')
            .select('id, agent_id, outbound_agent_id, status')
            .eq('agency_id', user.agency.id)
            .eq('status', 'active');
        const activeNumbers = numbers ?? [];
        let resolvedFromId: string | null = null;
        if (fromNumberId) {
            if (!activeNumbers.some((n) => n.id === fromNumberId)) {
                return NextResponse.json({ error: 'Phone number not found' }, { status: 404 });
            }
            resolvedFromId = fromNumberId;
        } else {
            const fallback = activeNumbers.find((n) => n.outbound_agent_id === agentId)
                ?? activeNumbers.find((n) => n.agent_id === agentId);
            if (!fallback && agent.provider !== 'bland') {
                return NextResponse.json({
                    error: 'Pick a phone number to call from, or assign one to this agent for outbound calls',
                }, { status: 400 });
            }
            resolvedFromId = fallback?.id ?? null;
        }

        // Do-not-call list: drop listed contacts before anything is created. If the list
        // cannot be read, create nothing (fail closed).
        let blocked: Set<string>;
        try {
            blocked = await findBlockedNumbers(supabase, user.agency.id, cleaned.contacts.map((c) => c.phone));
        } catch (err) {
            console.error('Do-not-call lookup failed:', err instanceof Error ? err.message : 'Unknown error');
            return NextResponse.json({ error: DNC_LOOKUP_FAILED_MESSAGE, code: 'do_not_call_check_failed' }, { status: 503 });
        }
        const contacts = cleaned.contacts.filter((c) => !blocked.has(c.phone));
        const skippedDoNotCall = cleaned.contacts.length - contacts.length;
        if (contacts.length === 0) {
            return NextResponse.json({
                error: 'Every contact is on your do-not-call list, so there is nobody to call.',
                code: 'do_not_call',
                skipped_do_not_call: skippedDoNotCall,
            }, { status: 400 });
        }

        const { data: campaign, error: campaignError } = await supabase
            .from('call_campaigns')
            .insert({
                agency_id: user.agency.id,
                agent_id: agentId,
                from_number_id: resolvedFromId,
                name,
                status: 'active',
                calls_per_batch: callsPerBatch,
                total_contacts: contacts.length,
                starts_at: startsAt.toISOString(),
                created_by: user.id,
            })
            .select()
            .single();

        if (campaignError || !campaign) {
            console.error('Campaign create error:', campaignError?.code);
            return NextResponse.json({ error: 'Failed to create campaign' }, { status: 500 });
        }

        const times = planCallTimes(contacts.length, startsAt, callsPerBatch);
        const rows = contacts.map((contact, i) => ({
            agency_id: user.agency.id,
            agent_id: agentId,
            campaign_id: campaign.id,
            from_number_id: resolvedFromId,
            to_number: contact.phone,
            contact_name: contact.name ?? null,
            scheduled_at: times[i].toISOString(),
            status: 'pending',
            metadata: {
                campaign_id: campaign.id,
                ...(contact.variables ? { variables: contact.variables } : {}),
            },
            lead_timezone: detectTimezone(contact.phone),
            trigger_source: 'campaign',
            created_by: user.id,
        }));

        for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
            const { error: insertError } = await supabase
                .from('scheduled_calls')
                .insert(rows.slice(i, i + INSERT_CHUNK));
            if (insertError) {
                console.error('Campaign contacts insert error:', insertError.code);
                // Roll back: deleting the campaign cascades to any inserted calls
                await supabase.from('call_campaigns').delete().eq('id', campaign.id);
                return NextResponse.json({ error: 'Failed to schedule campaign calls' }, { status: 500 });
            }
        }

        return NextResponse.json({
            data: campaign,
            summary: {
                scheduled: rows.length,
                skipped_invalid: cleaned.issues.length,
                skipped_duplicates: cleaned.duplicates,
                skipped_do_not_call: skippedDoNotCall,
                last_call_at: times[times.length - 1]?.toISOString(),
            },
        }, { status: 201 });
    } catch (error) {
        console.error('Error creating campaign:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
