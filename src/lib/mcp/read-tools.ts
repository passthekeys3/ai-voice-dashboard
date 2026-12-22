/** The read-only tools an AI assistant can use. */

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { loadCallAnalytics, loadCalls } from '@/lib/analytics/calls';
import { readProviderSettings } from '@/lib/agents/provider-settings';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import type { LiveBookingSettings } from '@/lib/booking/live-booking';
import { campaignDisplayStatus } from '@/lib/campaigns/contacts';
import { loadCampaignCounts } from '@/lib/campaigns/server';
import { VOICE_PROVIDERS } from '@/lib/constants/config';
import { KPI_STATUSES } from '@/lib/kpis/definition';
import { formatKpiValue } from '@/lib/kpis/evaluate';
import { loadKpisForView } from '@/lib/kpis/load';
import { loadClientReportData } from '@/lib/reports/build';
import { ServiceError } from '@/lib/service-error';
import type { Agent } from '@/types';
import { addTool, READ_ONLY, requireFeature, rowsOrThrow, type ToolContext } from './tool';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 100;
const MAX_TRANSCRIPT_CHARS = 40_000;

const id = (what: string) => z.uuid().describe(`${what} ID`);
const limit = z.number().int().min(1).max(MAX_ROWS).default(25).describe(`How many to return, up to ${MAX_ROWS}`);
const offset = z.number().int().min(0).max(10_000).default(0).describe('How many to skip, for the next page');
const date = (what: string) => z.iso.date().describe(`${what} (YYYY-MM-DD, UTC)`);

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999Z`);
const minutes = (seconds: number) => Math.round((seconds / 60) * 10) / 10;

/** Client rows hold provider keys, so only named columns leave this file. */
export async function findClient({ service, user }: ToolContext, clientId: string): Promise<{ id: string; name: string }> {
    const { data, error } = await service
        .from('clients')
        .select('id, name')
        .eq('id', clientId)
        .eq('agency_id', user.agency.id)
        .maybeSingle();
    if (error) rowsOrThrow({ data: null, error }, 'the client');
    if (!data) throw new ServiceError(404, 'No client has that ID.');
    return data;
}

async function clientNames({ service, user }: ToolContext, ids: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((v): v is string => !!v))];
    if (wanted.length === 0) return new Map();
    const rows = rowsOrThrow(
        await service.from('clients').select('id, name').eq('agency_id', user.agency.id).in('id', wanted),
        'client names',
    );
    return new Map(rows.map((c) => [c.id, c.name]));
}

async function agencyAgents({ db, user }: ToolContext) {
    return rowsOrThrow(
        await db.from('agents').select('id, name, client_id').eq('agency_id', user.agency.id).limit(1000),
        'agents',
    ) as { id: string; name: string; client_id: string | null }[];
}

export function addReadTools(server: McpServer, ctx: ToolContext): void {
    const { user, db, service } = ctx;
    const agencyId = user.agency.id;

    addTool(server, ctx, {
        name: 'list_clients',
        title: 'List clients',
        description: "Lists the agency's clients with each one's number of agents, calls this month and minutes this month (calendar month, UTC).",
        input: z.object({
            search: z.string().trim().max(100).optional().describe('Only clients whose name contains this'),
            limit, offset,
        }),
        annotations: READ_ONLY,
        run: async (args) => {
            let query = service
                .from('clients')
                .select('id, name, email, is_active, created_at', { count: 'exact' })
                .eq('agency_id', agencyId);
            if (args.search) query = query.ilike('name', `%${args.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
            const result = await query.order('name').order('id').range(args.offset, args.offset + args.limit - 1);
            const clients = rowsOrThrow(result, 'clients');

            const now = new Date();
            const agents = await agencyAgents(ctx);
            const calls = await loadCalls(db, {
                agentIds: agents.map((a) => a.id),
                start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
                end: now,
            });
            return {
                total: result.count ?? clients.length,
                clients: clients.map((c) => {
                    const own = calls.filter((call) => call.client_id === c.id);
                    return {
                        ...c,
                        agents: agents.filter((a) => a.client_id === c.id).length,
                        calls_this_month: own.length,
                        minutes_this_month: minutes(own.reduce((sum, call) => sum + (call.duration_seconds ?? 0), 0)),
                    };
                }),
            };
        },
    });

    addTool(server, ctx, {
        name: 'get_client_report',
        title: 'Get client report',
        description: "Gets one client's monthly report, with the same numbers as the report email: calls, minutes, completion rate, sentiment, custom KPIs and the change from the month before. Covers the last full month unless another month is given.",
        input: z.object({
            client_id: id('Client'),
            month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).optional().describe('Month to report on (YYYY-MM)'),
        }),
        annotations: READ_ONLY,
        run: async (args) => {
            const client = await findClient(ctx, args.client_id);
            const now = new Date();
            let reportFrom = now;
            if (args.month) {
                const [year, month] = args.month.split('-').map(Number);
                if (new Date(Date.UTC(year, month - 1, 1)) > now) throw new ServiceError(400, 'That month has not started yet.');
                // The report covers the month before the date it is given
                reportFrom = new Date(Date.UTC(year, month, 1));
            }
            const { period, stats, kpis } = await loadClientReportData({ supabase: service, client, agency: user.agency, now: reportFrom });
            return {
                client,
                period: period.label,
                compared_with: period.prevMonthName,
                month_still_running: period.end > now,
                stats,
                kpis,
            };
        },
    });

    addTool(server, ctx, {
        name: 'list_agents',
        title: 'List voice agents',
        description: "Lists the agency's voice agents with their client, provider and whether they are active. Can be filtered by client and provider.",
        input: z.object({
            client_id: id('Client').optional(),
            provider: z.enum(VOICE_PROVIDERS).optional().describe('Voice provider'),
            limit, offset,
        }),
        annotations: READ_ONLY,
        run: async (args) => {
            let query = db
                .from('agents')
                .select('id, name, provider, client_id, is_active, created_at', { count: 'exact' })
                .eq('agency_id', agencyId);
            if (args.client_id) query = query.eq('client_id', args.client_id);
            if (args.provider) query = query.eq('provider', args.provider);
            const result = await query.order('created_at', { ascending: false }).order('id').range(args.offset, args.offset + args.limit - 1);
            const agents = rowsOrThrow(result, 'agents');
            const names = await clientNames(ctx, agents.map((a) => a.client_id));
            return {
                total: result.count ?? agents.length,
                agents: agents.map((a) => ({ ...a, client_name: names.get(a.client_id) ?? null })),
            };
        },
    });

    addTool(server, ctx, {
        name: 'get_agent',
        title: 'Get voice agent',
        description: "Gets one voice agent's current setup from its provider: prompt, greeting, voice, language and model, plus its phone numbers and whether it books appointments during calls.",
        input: z.object({ agent_id: id('Agent') }),
        annotations: READ_ONLY,
        run: async (args) => {
            const agent = await findAgent(ctx, args.agent_id);
            const [settings, numbers, names] = await Promise.all([
                readProviderSettings(service, agencyId, agent).catch((error) => {
                    if (error instanceof ServiceError) return null;
                    throw error;
                }),
                db.from('phone_numbers')
                    .select('phone_number, inbound_agent_id, outbound_agent_id')
                    .eq('agency_id', agencyId)
                    .eq('status', 'active')
                    .or(`inbound_agent_id.eq.${agent.id},outbound_agent_id.eq.${agent.id}`),
                clientNames(ctx, [agent.client_id ?? null]),
            ]);
            const booking = agent.config?.live_booking as LiveBookingSettings | undefined;
            return {
                id: agent.id,
                name: agent.name,
                provider: agent.provider,
                is_active: agent.is_active,
                client_id: agent.client_id ?? null,
                client_name: names.get(agent.client_id ?? '') ?? null,
                ...(settings
                    ? {
                        prompt: settings.prompt ?? '',
                        greeting: settings.first_message ?? '',
                        voice_id: settings.voice_id ?? '',
                        voice_name: settings.voice_id && settings.voice_id === agent.config?.voice_id ? agent.config?.voice_name ?? null : null,
                        language: settings.language ?? '',
                        model: settings.llm_model || settings.model || '',
                    }
                    : { note: `Could not read this agent's prompt and voice from ${agent.provider}.` }),
                phone_numbers: rowsOrThrow(numbers, 'phone numbers').map((n) => ({
                    phone_number: n.phone_number,
                    answers_calls: n.inbound_agent_id === agent.id,
                    makes_calls: n.outbound_agent_id === agent.id,
                })),
                live_booking: booking?.enabled ? { enabled: true, calendar: booking.calendar, timezone: booking.timezone } : { enabled: false },
            };
        },
    });

    addTool(server, ctx, {
        name: 'list_calls',
        title: 'List calls',
        description: 'Lists calls, newest first, with time, agent, length, numbers, sentiment and summary. Can be filtered by client, agent, status and dates. Transcripts are not included; get_call returns them.',
        input: z.object({
            client_id: id('Client').optional(),
            agent_id: id('Agent').optional(),
            status: z.enum(KPI_STATUSES).optional().describe('Call status'),
            start_date: date('First day').optional(),
            end_date: date('Last day').optional(),
            limit, offset,
        }),
        annotations: READ_ONLY,
        run: async (args) => {
            const agents = await agencyAgents(ctx);
            const names = new Map(agents.map((a) => [a.id, a.name]));
            if (args.agent_id && !names.has(args.agent_id)) throw new ServiceError(404, 'No agent has that ID.');
            if (args.client_id) await findClient(ctx, args.client_id);
            if (agents.length === 0) return { total: 0, calls: [] };

            let query = db
                .from('calls')
                .select('id, agent_id, client_id, status, direction, started_at, duration_seconds, from_number, to_number, sentiment, summary', { count: 'exact' })
                .in('agent_id', args.agent_id ? [args.agent_id] : [...names.keys()]);
            if (args.client_id) query = query.eq('client_id', args.client_id);
            if (args.status) query = query.eq('status', args.status);
            if (args.start_date) query = query.gte('started_at', dayStart(args.start_date).toISOString());
            if (args.end_date) query = query.lte('started_at', dayEnd(args.end_date).toISOString());
            const result = await query.order('started_at', { ascending: false }).order('id').range(args.offset, args.offset + args.limit - 1);
            const calls = rowsOrThrow(result, 'calls');
            return {
                total: result.count ?? calls.length,
                calls: calls.map((c) => ({ ...c, agent_name: names.get(c.agent_id) ?? null })),
            };
        },
    });

    addTool(server, ctx, {
        name: 'get_call',
        title: 'Get call',
        description: "Gets one call's summary, outcome, scores and transcript.",
        input: z.object({ call_id: id('Call') }),
        annotations: READ_ONLY,
        run: async (args) => {
            const { data: call, error } = await db
                .from('calls')
                .select('id, agent_id, client_id, status, direction, started_at, ended_at, duration_seconds, from_number, to_number, summary, sentiment, topics, objections, call_score, transcript, ai_analysis:metadata->ai_analysis, agents!inner(name, agency_id)')
                .eq('id', args.call_id)
                .eq('agents.agency_id', agencyId)
                .maybeSingle();
            if (error) rowsOrThrow({ data: null, error }, 'the call');
            if (!call) throw new ServiceError(404, 'No call has that ID.');

            const { agents, ai_analysis, transcript, ...rest } = call as unknown as Record<string, unknown> & {
                agents: { name: string };
                ai_analysis: { call_outcome?: string; lead_score?: number; action_items?: string[] } | null;
                transcript: string | null;
            };
            return {
                ...rest,
                agent_name: agents.name,
                outcome: ai_analysis?.call_outcome ?? null,
                lead_score: ai_analysis?.lead_score ?? null,
                action_items: ai_analysis?.action_items ?? [],
                transcript: transcript?.slice(0, MAX_TRANSCRIPT_CHARS) ?? null,
                transcript_cut_short: (transcript?.length ?? 0) > MAX_TRANSCRIPT_CHARS,
            };
        },
    });

    addTool(server, ctx, {
        name: 'get_analytics',
        title: 'Get call analytics',
        description: 'Gets call totals for the whole agency or one client: calls, minutes, cost in dollars, percent completed, average length in minutes, and calls by day and by agent. Covers the last 30 days unless days or dates are given. Custom KPIs are included when the period is given in days.',
        input: z.object({
            client_id: id('Client').optional(),
            days: z.number().int().min(1).max(365).optional().describe('Period ending now, in days'),
            start_date: date('First day').optional(),
            end_date: date('Last day').optional(),
        }),
        annotations: READ_ONLY,
        run: async (args) => {
            const byDates = args.start_date !== undefined || args.end_date !== undefined;
            if (byDates && args.days !== undefined) throw new ServiceError(400, 'Give either days or dates, not both.');
            const now = new Date();
            const days = args.days ?? 30;
            const end = args.end_date ? dayEnd(args.end_date) : now;
            const start = args.start_date ? dayStart(args.start_date) : new Date(end.getTime() - days * DAY_MS);
            if (start > end) throw new ServiceError(400, 'The start date is after the end date.');
            if (end.getTime() - start.getTime() > 366 * DAY_MS) throw new ServiceError(400, 'The period can be up to one year.');

            const client = args.client_id ? await findClient(ctx, args.client_id) : null;
            const agents = await agencyAgents(ctx);
            const analytics = await loadCallAnalytics(db, { agents, clientId: client?.id, start, end });

            let kpis: { name: string; value: string }[] = [];
            if (!byDates) {
                const { subscription_price_id, subscription_status, beta_ends_at } = user.agency;
                const { results } = await loadKpisForView({
                    supabase: service,
                    agencyId,
                    featureEnabled: checkFeatureAccess(subscription_price_id, subscription_status, 'custom_kpis', beta_ends_at) === null,
                    clientId: client?.id,
                    agentIds: agents.map((a) => a.id),
                    days,
                    canSeeCosts: true,
                });
                kpis = results.map(({ kpi, value }) => ({ name: kpi.name, value: formatKpiValue(kpi, value) }));
            }
            return {
                client,
                start: start.toISOString(),
                end: end.toISOString(),
                ...analytics,
                calls_by_day: analytics.calls_by_day.filter((d) => d.count > 0),
                custom_kpis: kpis,
            };
        },
    });

    addTool(server, ctx, {
        name: 'list_campaigns',
        title: 'List campaigns',
        description: 'Lists outbound call campaigns, newest first, with their status and how many calls are waiting, completed and failed.',
        input: z.object({ limit, offset }),
        annotations: READ_ONLY,
        run: async (args) => {
            requireFeature(user, 'outbound_campaigns', 'Outbound campaigns are');
            const result = await db
                .from('call_campaigns')
                .select('id, name, status, agent_id, total_contacts, calls_per_batch, starts_at, created_at, agent:agents(name)', { count: 'exact' })
                .eq('agency_id', agencyId)
                .order('created_at', { ascending: false })
                .order('id')
                .range(args.offset, args.offset + args.limit - 1);
            const campaigns = rowsOrThrow(result, 'campaigns');
            const counts = await loadCampaignCounts(db, campaigns.map((c) => c.id));
            return {
                total: result.count ?? campaigns.length,
                campaigns: campaigns.map(({ agent, ...c }) => ({
                    ...c,
                    status: campaignDisplayStatus(c.status, counts[c.id], c.starts_at),
                    agent_name: (agent as unknown as { name: string } | null)?.name ?? null,
                    calls: counts[c.id],
                })),
            };
        },
    });

    addTool(server, ctx, {
        name: 'list_phone_numbers',
        title: 'List phone numbers',
        description: "Lists the agency's active phone numbers and which agent each one uses for incoming and outgoing calls.",
        input: z.object({ limit, offset }),
        annotations: READ_ONLY,
        run: async (args) => {
            const result = await db
                .from('phone_numbers')
                .select(`
                    id, phone_number, nickname, provider,
                    inbound_agent:agents!phone_numbers_inbound_agent_id_fkey(id, name),
                    outbound_agent:agents!phone_numbers_outbound_agent_id_fkey(id, name)
                `, { count: 'exact' })
                .eq('agency_id', agencyId)
                .eq('status', 'active')
                .order('created_at', { ascending: false })
                .order('id')
                .range(args.offset, args.offset + args.limit - 1);
            const numbers = rowsOrThrow(result, 'phone numbers');
            return { total: result.count ?? numbers.length, phone_numbers: numbers };
        },
    });
}

type AgentRow = Pick<Agent, 'id' | 'name' | 'provider' | 'external_id' | 'config' | 'is_active'> & { client_id: string | null };

export async function findAgent({ db, user }: ToolContext, agentId: string): Promise<AgentRow> {
    const { data, error } = await db
        .from('agents')
        .select('id, name, provider, external_id, client_id, config, is_active')
        .eq('id', agentId)
        .eq('agency_id', user.agency.id)
        .maybeSingle();
    if (error) rowsOrThrow({ data: null, error }, 'the agent');
    if (!data) throw new ServiceError(404, 'No agent has that ID.');
    return data as AgentRow;
}
