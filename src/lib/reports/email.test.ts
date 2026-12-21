import { describe, it, expect } from 'vitest';
import { clientReportEmail, type ClientReportEmailParams } from './email';
import { computeReportStats, type ReportCall } from './stats';
import type { EmailIdentity } from '@/lib/email/white-label';

const identity: EmailIdentity = {
    fromName: 'Acme Voice',
    replyTo: 'help@acme.io',
    color: '#112233',
    portalUrl: 'https://portal.acme.io',
};

function call(over: Partial<ReportCall> = {}): ReportCall {
    return { started_at: '2026-11-03T10:00:00Z', status: 'completed', direction: 'inbound', sentiment: 'positive', duration_seconds: 125, ...over };
}

function build(over: Partial<ClientReportEmailParams> = {}, cur = [call(), call(), call({ status: 'failed', direction: 'outbound' })], prev: ReportCall[] = [call()]) {
    return clientReportEmail({
        identity,
        clientName: 'Bright Dental',
        periodLabel: 'November 2026',
        previousMonthName: 'October',
        stats: computeReportStats(cur, prev),
        kpis: [],
        dashboardUrl: 'https://portal.acme.io/login',
        unsubscribeUrl: 'https://portal.acme.io/report-unsubscribe?c=1&e=a%40b.com&t=abc',
        ...over,
    });
}

describe('clientReportEmail', () => {
    it('builds the subject, with a [Test] prefix only for tests', () => {
        expect(build().subject).toBe('Your November 2026 call report for Bright Dental');
        expect(build({ test: true }).subject).toBe('[Test] Your November 2026 call report for Bright Dental');
    });

    it('escapes dynamic values', () => {
        const { html, subject } = build({
            clientName: '<script>alert(1)</script>',
            identity: { ...identity, fromName: 'Acme <b>&</b>' },
            kpis: [{ name: '<img src=x onerror=1>', value: '5"', change: null }],
        });
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<img src=x');
        expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
        expect(html).toContain('Acme &lt;b&gt;&amp;&lt;/b&gt;');
        expect(subject).toContain('<script>'); // subjects are plain text, not HTML
    });

    it('never mentions the platform brand', () => {
        const { html, text, subject } = build({ test: true, kpis: [{ name: 'Bookings', value: '3', change: null }] });
        for (const s of [html, text, subject]) expect(s.toLowerCase()).not.toContain('buildvoiceai');
    });

    it('includes the unsubscribe link and dashboard button, in html and text', () => {
        const { html, text } = build();
        const url = 'https://portal.acme.io/report-unsubscribe?c=1&amp;e=a%40b.com&amp;t=abc';
        expect(html).toContain(`href="${url}"`);
        expect(html).toContain('Unsubscribe</a>');
        expect(html).toContain('href="https://portal.acme.io/login"');
        expect(html).toContain('Open your dashboard');
        expect(text).toContain('Unsubscribe: https://portal.acme.io/report-unsubscribe?c=1&e=a%40b.com&t=abc');
        expect(text).toContain('Open your dashboard: https://portal.acme.io/login');
        expect(text).toContain("You're getting this because Acme Voice set up monthly reports for Bright Dental.");
    });

    it('shows the headline numbers and the split', () => {
        const { text } = build();
        expect(text).toContain('Calls: 3');
        expect(text).toContain('Completion rate: 67%');
        expect(text).toContain('Minutes: 6');
        expect(text).toContain('Average call length: 2m 05s');
        expect(text).toContain('Positive sentiment: 100%');
        expect(text).toContain('Call split: 2 inbound, 1 outbound');
        expect(text).toContain('Busiest day: Tuesday');
    });

    it('shows month-over-month lines', () => {
        const up = build().text;
        expect(up).toContain('▲ 200% vs October');
        const down = build({}, [call()], [call(), call()]).text;
        expect(down).toContain('▼ 50% vs October');
        const pts = build({}, [call(), call({ status: 'failed' })], [call(), call()]).text;
        expect(pts).toContain('▼ 50 pts vs October');
    });

    it('says so when there were no calls the month before', () => {
        const { text, html } = build({}, undefined, []);
        expect(text).toContain('No calls in October');
        expect(html).toContain('No calls in October');
    });

    it('renders KPI rows (max 6) with their change', () => {
        const kpis = Array.from({ length: 8 }, (_, i) => ({
            name: `KPI ${i + 1}`,
            value: `${i + 1}%`,
            change: i === 0 ? { direction: 'up' as const, kind: 'points' as const, amount: 2.5 } : null,
        }));
        const { html, text } = build({ kpis });
        expect(html).toContain('KPI 1');
        expect(html).toContain('KPI 6');
        expect(html).not.toContain('KPI 7');
        expect(text).toContain('KPI 1: 1% (▲ 2.5 pts)');
        expect(text).not.toContain('KPI 7');
        expect(build().html).not.toContain('Your key numbers');
    });

    it('handles a month with no calls', () => {
        const { text } = build({}, [], []);
        expect(text).toContain('Calls: 0');
        expect(text).toContain('Completion rate: —');
        expect(text).not.toContain('Busiest day');
    });
});
