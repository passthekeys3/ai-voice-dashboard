import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { createServiceClient } from '@/lib/supabase/server';
import { sendEmail } from '@/lib/email/send';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { loadClientReportData, renderClientReport, type ReportAgency } from '@/lib/reports/build';
import { isInSendWindow, previousMonthPeriod } from '@/lib/reports/period';
import { MAX_REPORT_RECIPIENTS, normalizeRecipients } from '@/lib/reports/recipients';
import { SEND_SPACING_MS, sleep } from '@/lib/reports/throttle';

export const maxDuration = 60;

/** Stop starting new clients after this long; the rest go out on the next daily run. */
const TIME_BUDGET_MS = 45_000;

/** A 'sending' claim not touched for this long belongs to a run that died; take it over. */
const STALE_CLAIM_MS = 30 * 60 * 1000;

interface ClientRow {
    id: string;
    name: string;
    agency_id: string;
    report_recipients: string[] | null;
    agencies: ReportAgency | ReportAgency[] | null;
}

/**
 * Monthly client report cron.
 *
 * Runs daily. During the first days of the month it emails each enabled client's recipients
 * a white-labelled summary of the previous calendar month (UTC). client_report_sends holds
 * one row per (client, month), so a month is never sent twice and a run that fails halfway
 * is picked up by the next day's run.
 *
 * Protected by CRON_SECRET.
 */
export async function POST(request: NextRequest) {
    try {
        const authHeader = request.headers.get('authorization');
        const cronSecret = process.env.CRON_SECRET;

        if (!cronSecret) {
            console.error('CRON_SECRET not configured - rejecting cron request for security');
            return NextResponse.json({ error: 'Service not configured' }, { status: 503 });
        }

        const expected = `Bearer ${cronSecret}`;
        if (!authHeader || authHeader.length !== expected.length ||
            !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected))) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const startedAt = Date.now();
        const now = new Date();
        if (!isInSendWindow(now)) {
            return NextResponse.json({ skipped: 'outside window' });
        }

        const supabase = createServiceClient();
        const period = previousMonthPeriod(now);

        const { data: clients, error: clientsError } = await supabase
            .from('clients')
            .select('id, name, agency_id, report_recipients, agencies!inner(id, name, branding, custom_domain, domain_verified, subscription_price_id, subscription_status, beta_ends_at)')
            .eq('report_enabled', true)
            .eq('is_active', true);

        if (clientsError) {
            console.error('[CLIENT REPORTS] Error fetching clients:', clientsError.code);
            return NextResponse.json({ error: 'Failed to fetch clients' }, { status: 500 });
        }

        // Resend rate-limits per team, so space sends out across the whole run (not before the first).
        let sentAny = false;
        const counts = { sent: 0, skippedNoCalls: 0, skippedTier: 0, alreadyDone: 0, failed: 0, deferred: 0 };

        for (const row of (clients ?? []) as unknown as ClientRow[]) {
            const agency = Array.isArray(row.agencies) ? row.agencies[0] : row.agencies;
            const recipients = normalizeRecipients(row.report_recipients ?? []).valid.slice(0, MAX_REPORT_RECIPIENTS);
            if (!agency || recipients.length === 0) continue;

            if (checkFeatureAccess(agency.subscription_price_id, agency.subscription_status, 'white_label', agency.beta_ends_at) !== null) {
                counts.skippedTier++;
                continue;
            }

            if (Date.now() - startedAt > TIME_BUDGET_MS) {
                counts.deferred++;
                continue;
            }

            let claimed = false;
            try {
                const { data: existing } = await supabase
                    .from('client_report_sends')
                    .select('id, status, updated_at')
                    .eq('client_id', row.id)
                    .eq('period_start', period.periodStart)
                    .maybeSingle();
                if (existing) {
                    const cutoff = new Date(Date.now() - STALE_CLAIM_MS).toISOString();
                    const stale = existing.status === 'sending' && new Date(existing.updated_at).getTime() < Date.parse(cutoff);
                    if (!stale) {
                        counts.alreadyDone++;
                        continue;
                    }
                    // Abandoned claim. The filters make sure a live run's row is never removed.
                    await supabase
                        .from('client_report_sends')
                        .delete()
                        .eq('id', existing.id)
                        .eq('status', 'sending')
                        .lt('updated_at', cutoff);
                }

                // Claim the month. A unique violation means another run already has it.
                const { error: claimError } = await supabase
                    .from('client_report_sends')
                    .insert({
                        client_id: row.id,
                        agency_id: agency.id,
                        period_start: period.periodStart,
                        status: 'sending',
                        recipient_count: recipients.length,
                    });
                if (claimError) {
                    if (claimError.code === '23505') {
                        counts.alreadyDone++;
                    } else {
                        console.error('[CLIENT REPORTS] Claim failed:', claimError.code);
                        counts.failed++;
                    }
                    continue;
                }
                claimed = true;

                const client = { id: row.id, name: row.name };
                const data = await loadClientReportData({ supabase, client, agency, now });

                if (data.stats.totalCalls === 0) {
                    await supabase
                        .from('client_report_sends')
                        .update({ status: 'skipped_no_calls', updated_at: new Date().toISOString() })
                        .eq('client_id', row.id)
                        .eq('period_start', period.periodStart);
                    counts.skippedNoCalls++;
                    continue;
                }

                // One email per recipient: never expose recipients to each other, and each
                // gets their own unsubscribe link.
                let sentCount = 0;
                for (const recipient of recipients) {
                    try {
                        const { email, unsubscribe } = renderClientReport({ data, client, recipientEmail: recipient });
                        if (sentAny) await sleep(SEND_SPACING_MS);
                        sentAny = true;
                        const ok = await sendEmail({
                            to: recipient,
                            subject: email.subject,
                            html: email.html,
                            text: email.text,
                            fromName: data.identity.fromName,
                            replyTo: data.identity.replyTo,
                            headers: {
                                'List-Unsubscribe': `<${unsubscribe.oneClickUrl}>`,
                                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                            },
                        });
                        if (ok) sentCount++;
                    } catch (err) {
                        console.error('[CLIENT REPORTS] Recipient failed:', err instanceof Error ? err.message : 'Unknown error');
                    }
                }

                if (sentCount > 0) {
                    await supabase
                        .from('client_report_sends')
                        .update({
                            status: 'sent',
                            recipient_count: recipients.length,
                            sent_count: sentCount,
                            updated_at: new Date().toISOString(),
                        })
                        .eq('client_id', row.id)
                        .eq('period_start', period.periodStart);
                    counts.sent++;
                } else {
                    await releaseClaim(supabase, row.id, period.periodStart);
                    counts.failed++;
                }
                claimed = false;
            } catch (err) {
                console.error(`[CLIENT REPORTS] Client ${row.id} failed:`, err instanceof Error ? err.message : 'Unknown error');
                counts.failed++;
                if (claimed) await releaseClaim(supabase, row.id, period.periodStart);
            }
        }

        console.info('[CLIENT REPORTS] Complete:', counts);
        return NextResponse.json({ period: period.periodStart, ...counts });
    } catch (error) {
        console.error('[CLIENT REPORTS] Fatal error:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

/** Delete the claim so tomorrow's run retries this client. */
async function releaseClaim(supabase: ReturnType<typeof createServiceClient>, clientId: string, periodStart: string) {
    try {
        await supabase
            .from('client_report_sends')
            .delete()
            .eq('client_id', clientId)
            .eq('period_start', periodStart);
    } catch (err) {
        console.error('[CLIENT REPORTS] Could not release claim:', err instanceof Error ? err.message : 'Unknown error');
    }
}

// Vercel Cron invokes paths with GET (sending Authorization: Bearer $CRON_SECRET);
// POST stays for manual runs.
export const GET = POST;
