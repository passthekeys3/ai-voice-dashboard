/**
 * The monthly client report email. White-labelled: the agency's name, logo and colour,
 * links to the agency's portal, nothing that mentions the platform.
 */

import { escapeHtml } from '@/lib/email/templates';
import { brandedLayout, button, type EmailIdentity } from '@/lib/email/white-label';
import type { KpiChange } from '@/lib/kpis/evaluate';
import type { ReportStats } from './stats';

export interface ReportKpiRow {
    name: string;
    /** Already formatted, e.g. "37.5%" */
    value: string;
    change: KpiChange | null;
}

export interface ClientReportEmailParams {
    identity: EmailIdentity;
    clientName: string;
    /** e.g. 'December 2026' */
    periodLabel: string;
    /** Name of the month before, e.g. 'November'; used in the comparison lines. */
    previousMonthName?: string;
    stats: ReportStats;
    kpis?: ReportKpiRow[];
    dashboardUrl: string;
    unsubscribeUrl: string;
    test?: boolean;
}

export const MAX_REPORT_KPIS = 6;

const TEXT = '#334155';
const MUTED = '#64748b';
const UP = '#15803d';
const DOWN = '#b91c1c';

export function formatDuration(seconds: number | null): string {
    if (seconds === null) return '—';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m === 0 ? `${s}s` : `${m}m ${String(s).padStart(2, '0')}s`;
}

interface Tile {
    label: string;
    value: string;
    /** Small month-over-month line; null to omit */
    note: { text: string; tone: 'up' | 'down' | 'flat' | 'none' } | null;
}

function arrowNote(amount: number, unit: string, suffix: string): Tile['note'] {
    if (amount === 0) return { text: `No change ${suffix}`, tone: 'flat' };
    return { text: `${amount > 0 ? '▲' : '▼'} ${Math.abs(amount)}${unit} ${suffix}`, tone: amount > 0 ? 'up' : 'down' };
}

function tiles(stats: ReportStats, prevName: string): Tile[] {
    const vs = `vs ${prevName}`;
    const c = stats.changes;
    const noPrev: Tile['note'] = { text: `No calls in ${prevName}`, tone: 'none' };

    const callsNote = c.totalCalls.previous === null
        ? noPrev
        : c.totalCalls.pctChange === null ? null : arrowNote(c.totalCalls.pctChange, '%', vs);
    // "No calls in <month>" appears once, on the Calls tile.
    const minutesNote = c.totalMinutes.previous === null
        ? null
        : c.totalMinutes.pctChange === null ? null : arrowNote(c.totalMinutes.pctChange, '%', vs);
    const rateNote = c.completionRate.pointChange === null
        ? null
        : arrowNote(c.completionRate.pointChange, Math.abs(c.completionRate.pointChange) === 1 ? ' pt' : ' pts', vs);

    return [
        { label: 'Calls', value: stats.totalCalls.toLocaleString('en-US'), note: callsNote },
        {
            label: 'Completion rate',
            value: stats.completionRate === null ? '—' : `${stats.completionRate}%`,
            note: stats.completionRate === null ? null : rateNote,
        },
        { label: 'Minutes', value: stats.totalMinutes.toLocaleString('en-US'), note: minutesNote },
        { label: 'Average call length', value: formatDuration(stats.avgDurationSeconds), note: null },
        {
            label: 'Positive sentiment',
            value: stats.positiveShare === null ? '—' : `${stats.positiveShare}%`,
            note: null,
        },
    ];
}

function noteColor(tone: 'up' | 'down' | 'flat' | 'none'): string {
    return tone === 'up' ? UP : tone === 'down' ? DOWN : MUTED;
}

function tileCell(identity: EmailIdentity, t: Tile): string {
    const note = t.note
        ? `<div style="margin-top:4px;font-size:12px;color:${noteColor(t.note.tone)};">${escapeHtml(t.note.text)}</div>`
        : '';
    return `<td width="50%" valign="top" style="padding:6px;">
<div style="border:1px solid #e2e8f0;border-top:3px solid ${identity.color};border-radius:8px;padding:12px 14px;">
<div style="font-size:12px;color:${MUTED};">${escapeHtml(t.label)}</div>
<div style="margin-top:2px;font-size:22px;font-weight:700;color:#0f172a;">${escapeHtml(t.value)}</div>${note}
</div></td>`;
}

function kpiChangeText(change: KpiChange | null): { text: string; tone: 'up' | 'down' | 'flat' } | null {
    if (!change) return null;
    const unit = change.kind === 'points' ? (change.amount === 1 ? ' pt' : ' pts') : '%';
    if (change.direction === 'flat') return { text: 'No change', tone: 'flat' };
    return {
        text: `${change.direction === 'up' ? '▲' : '▼'} ${change.amount}${unit}`,
        tone: change.direction,
    };
}

export function clientReportEmail(params: ClientReportEmailParams): { subject: string; html: string; text: string } {
    const { identity, clientName, periodLabel, stats, dashboardUrl, unsubscribeUrl, test } = params;
    const prevName = params.previousMonthName || 'last month';
    const kpis = (params.kpis ?? []).slice(0, MAX_REPORT_KPIS);
    const agency = identity.fromName;

    const subject = `${test ? '[Test] ' : ''}Your ${periodLabel} call report for ${clientName}`;
    const t = tiles(stats, prevName);

    // Two tiles per row; the odd one out sits alone on the last row.
    let grid = '';
    for (let i = 0; i < t.length; i += 2) {
        const pair = t.slice(i, i + 2).map((x) => tileCell(identity, x)).join('');
        const filler = t.slice(i, i + 2).length === 1 ? '<td width="50%"></td>' : '';
        grid += `<tr>${pair}${filler}</tr>`;
    }

    const split = `${stats.inbound.toLocaleString('en-US')} inbound, ${stats.outbound.toLocaleString('en-US')} outbound`;
    const detailRows: [string, string][] = [['Call split', split]];
    if (stats.busiestWeekday) detailRows.push(['Busiest day', stats.busiestWeekday]);
    const details = detailRows
        .map(([k, v]) => `<tr><td style="padding:6px 0;font-size:14px;color:${MUTED};">${escapeHtml(k)}</td><td align="right" style="padding:6px 0;font-size:14px;font-weight:600;color:${TEXT};">${escapeHtml(v)}</td></tr>`)
        .join('');

    let kpiHtml = '';
    if (kpis.length > 0) {
        const rows = kpis.map((k) => {
            const ch = kpiChangeText(k.change);
            const chHtml = ch ? `<div style="font-size:12px;color:${noteColor(ch.tone)};">${escapeHtml(ch.text)}</div>` : '';
            return `<tr><td style="padding:8px 0;border-top:1px solid #e2e8f0;font-size:14px;color:${TEXT};">${escapeHtml(k.name)}</td><td align="right" style="padding:8px 0;border-top:1px solid #e2e8f0;font-size:14px;font-weight:600;color:${TEXT};">${escapeHtml(k.value)}${chHtml}</td></tr>`;
        }).join('');
        kpiHtml = `<p style="margin:24px 0 4px;font-size:13px;font-weight:600;color:${TEXT};">Your key numbers</p>
<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${rows}</table>`;
    }

    const html = brandedLayout(identity, `
<p style="margin:0 0 8px;font-size:15px;color:${TEXT};line-height:1.6;">Hi,</p>
<p style="margin:0 0 16px;font-size:15px;color:${TEXT};line-height:1.6;">Here is how <strong>${escapeHtml(clientName)}</strong> did in ${escapeHtml(periodLabel)}.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">${grid}</table>
<table width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 0;">${details}</table>${kpiHtml}
<div style="margin-top:24px;">${button(identity, dashboardUrl, 'Open your dashboard')}</div>
<p style="margin:0;font-size:12px;color:${MUTED};line-height:1.6;">You&rsquo;re getting this because ${escapeHtml(agency)} set up monthly reports for ${escapeHtml(clientName)}. <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a></p>`);

    const lines: string[] = [
        'Hi,',
        '',
        `Here is how ${clientName} did in ${periodLabel}.`,
        '',
    ];
    for (const tile of t) lines.push(`${tile.label}: ${tile.value}${tile.note ? ` (${tile.note.text})` : ''}`);
    lines.push('', `Call split: ${split}`);
    if (stats.busiestWeekday) lines.push(`Busiest day: ${stats.busiestWeekday}`);
    if (kpis.length > 0) {
        lines.push('', 'Your key numbers');
        for (const k of kpis) {
            const ch = kpiChangeText(k.change);
            lines.push(`${k.name}: ${k.value}${ch ? ` (${ch.text})` : ''}`);
        }
    }
    lines.push(
        '',
        `Open your dashboard: ${dashboardUrl}`,
        '',
        `You're getting this because ${agency} set up monthly reports for ${clientName}.`,
        `Unsubscribe: ${unsubscribeUrl}`,
    );

    return { subject, html, text: lines.join('\n') };
}
