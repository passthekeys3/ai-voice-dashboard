import { NextRequest, NextResponse } from 'next/server';
import { refuseUnlessCron } from '@/lib/cron-auth';
import { createServiceClient } from '@/lib/supabase/server';

/**
 * Data Cleanup Cron
 *
 * POST /api/cron/cleanup
 *
 * Runs weekly to clean up old log entries and prevent unbounded table growth.
 * - Trigger logs (api, ghl, hubspot): 90 days retention
 * - Workflow execution logs: 90 days retention
 * - Completed scheduled calls: 30 days retention
 * - Rate limit counters: removed once expired
 *
 * Protected by CRON_SECRET bearer token.
 */
export async function POST(request: NextRequest) {
    try {
        const refused = refuseUnlessCron(request);
        if (refused) return refused;

        const supabase = createServiceClient();
        const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
        const old = (table: string) => supabase.from(table).delete({ count: 'exact' });

        const cleanups = {
            api_trigger_log: old('api_trigger_log').lt('created_at', daysAgo(90)),
            ghl_trigger_log: old('ghl_trigger_log').lt('created_at', daysAgo(90)),
            hubspot_trigger_log: old('hubspot_trigger_log').lt('created_at', daysAgo(90)),
            workflow_execution_log: old('workflow_execution_log').lt('created_at', daysAgo(90)),
            'scheduled_calls (completed/failed)': old('scheduled_calls').in('status', ['completed', 'failed']).lt('updated_at', daysAgo(30)),
            // Stops a webhook being handled twice. Stripe retries for up to 72 hours, voice providers for a few.
            webhook_events: old('webhook_events').lt('created_at', daysAgo(14)),
            rate_limits: old('rate_limits').lt('expires_at', daysAgo(0)),
        };

        const results: { table: string; deleted: number; error?: string }[] = [];
        for (const [table, cleanup] of Object.entries(cleanups)) {
            const { count, error } = await cleanup;
            results.push({ table, deleted: count || 0, ...(error && { error: error.code }) });
        }

        const totalDeleted = results.reduce((sum, r) => sum + r.deleted, 0);
        const errors = results.filter(r => r.error);

        console.info(`Data cleanup completed: ${totalDeleted} rows deleted across ${results.length} tables`);
        if (errors.length > 0) {
            console.warn('Cleanup errors:', errors);
        }

        return NextResponse.json({
            success: true,
            totalDeleted,
            results,
        });
    } catch (error) {
        console.error('Data cleanup cron error:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}

// Vercel Cron invokes paths with GET (sending Authorization: Bearer $CRON_SECRET);
// POST stays for manual runs and the Supabase pg_cron scheduler.
export const GET = POST;
