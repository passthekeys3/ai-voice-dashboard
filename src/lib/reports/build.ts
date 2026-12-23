/**
 * Build the monthly report for one client. DB access is kept thin here; the numbers come
 * from `stats.ts`, the layout from `email.ts`, and KPI math from `lib/kpis`.
 */

import type { createServiceClient } from '@/lib/supabase/server';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { emailIdentity, type EmailIdentity, type WhiteLabelAgency } from '@/lib/email/white-label';
import { kpiUsesCost } from '@/lib/kpis/definition';
import { evaluateKpi, formatKpiValue, type KpiCall } from '@/lib/kpis/evaluate';
import { KPI_CALL_LIMIT, toCustomKpi, toKpiCall } from '@/lib/kpis/compute';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { clientReportEmail, MAX_REPORT_KPIS, type ReportKpiRow } from './email';
import { previousMonthPeriod, type ReportPeriod } from './period';
import { computeReportStats, type ReportStats } from './stats';
import { unsubscribeUrls } from './unsubscribe';

type ServiceClient = ReturnType<typeof createServiceClient>;

export interface ReportAgency extends WhiteLabelAgency {
    id: string;
    subscription_price_id?: string | null;
    subscription_status?: string | null;
    beta_ends_at?: string | null;
}

export interface ReportClient {
    id: string;
    name: string;
}

export interface ClientReportData {
    period: ReportPeriod;
    identity: EmailIdentity;
    stats: ReportStats;
    kpis: ReportKpiRow[];
}

/** Load last month's (and the month before's) calls and compute everything the email shows. */
export async function loadClientReportData(params: {
    supabase: ServiceClient;
    client: ReportClient;
    agency: ReportAgency;
    now: Date;
}): Promise<ClientReportData> {
    const { supabase, client, agency, now } = params;
    const period = previousMonthPeriod(now);
    const identity = emailIdentity(agency);

    // Custom KPIs are a paid feature. Cost-based ones are always dropped: reports get forwarded.
    let kpiDefs: ReturnType<typeof toCustomKpi>[] = [];
    if (checkFeatureAccess(agency.subscription_price_id, agency.subscription_status, 'custom_kpis', agency.beta_ends_at) === null) {
        const { data, error } = await supabase
            .from('custom_kpis')
            .select('*')
            .eq('agency_id', agency.id)
            .or(`client_id.is.null,client_id.eq.${client.id}`)
            .order('position', { ascending: true });
        if (error) throw new Error(`Failed to load KPIs (${error.code ?? 'unknown'})`);
        kpiDefs = ((data ?? []) as Record<string, unknown>[])
            .map(toCustomKpi)
            .filter((k) => !kpiUsesCost(k))
            .slice(0, MAX_REPORT_KPIS);
    }

    const needsSummary = kpiDefs.some((k) => k.filters.summary_contains);
    const needsAnalysis = kpiDefs.some((k) => k.filters.outcomes?.length || k.field === 'lead_score');
    const columns = [
        'agent_id',
        'started_at',
        'status',
        'direction',
        'sentiment',
        'duration_seconds',
        'call_score',
        'conversion_score',
        ...(needsSummary ? ['summary'] : []),
        ...(needsAnalysis ? ['ai_analysis:metadata->ai_analysis'] : []),
    ].join(',');

    const { data: rows, error } = await fetchAll<Record<string, unknown>>((from, to) => supabase
        .from('calls')
        .select(columns)
        .eq('client_id', client.id)
        .gte('started_at', period.prevStart.toISOString())
        .lt('started_at', period.end.toISOString())
        .order('started_at', { ascending: false })
        .order('id')
        .range(from, to), KPI_CALL_LIMIT);
    if (error) throw new Error(`Failed to load calls (${error.code ?? 'unknown'})`);

    const current: KpiCall[] = [];
    const previous: KpiCall[] = [];
    for (const row of rows) {
        const call = toKpiCall(row);
        if (new Date(call.started_at).getTime() >= period.start.getTime()) current.push(call);
        else previous.push(call);
    }

    const stats = computeReportStats(current, previous);
    const kpis = kpiDefs.map((kpi): ReportKpiRow => {
        const result = evaluateKpi(kpi, current, previous);
        return { name: kpi.name, value: formatKpiValue(kpi, result.value), change: result.change };
    });

    return { period, identity, stats, kpis };
}

/** Render the report email for one recipient. Without a recipient the unsubscribe link is a placeholder (previews). */
export function renderClientReport(params: {
    data: ClientReportData;
    client: ReportClient;
    test?: boolean;
    recipientEmail?: string;
}) {
    const { data, client, test, recipientEmail } = params;
    const unsubscribe = recipientEmail
        ? unsubscribeUrls(data.identity.portalUrl, client.id, recipientEmail)
        : { pageUrl: '#', oneClickUrl: '#' };

    const email = clientReportEmail({
        identity: data.identity,
        clientName: client.name,
        periodLabel: data.period.label,
        previousMonthName: data.period.prevMonthName,
        stats: data.stats,
        kpis: data.kpis,
        dashboardUrl: `${data.identity.portalUrl}/login`,
        unsubscribeUrl: unsubscribe.pageUrl,
        test,
    });
    return { stats: data.stats, email, unsubscribe };
}

export async function buildClientReport(params: {
    supabase: ServiceClient;
    client: ReportClient;
    agency: ReportAgency;
    now: Date;
    test?: boolean;
    recipientEmail?: string;
}) {
    const data = await loadClientReportData(params);
    return renderClientReport({ data, client: params.client, test: params.test, recipientEmail: params.recipientEmail });
}
