import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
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
        // Verify cron secret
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

        const supabase = createServiceClient();
        const now = new Date();
        const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

        const results: { table: string; deleted: number; error?: string }[] = [];

        // Clean up API trigger logs (90 days)
        const { count: apiTriggerCount, error: apiTriggerErr } = await supabase
            .from('api_trigger_log')
            .delete({ count: 'exact' })
            .lt('created_at', ninetyDaysAgo);

        results.push({
            table: 'api_trigger_log',
            deleted: apiTriggerCount || 0,
            ...(apiTriggerErr && { error: apiTriggerErr.code }),
        });

        // Clean up GHL trigger logs (90 days)
        const { count: ghlCount, error: ghlErr } = await supabase
            .from('ghl_trigger_log')
            .delete({ count: 'exact' })
            .lt('created_at', ninetyDaysAgo);

        results.push({
            table: 'ghl_trigger_log',
            deleted: ghlCount || 0,
            ...(ghlErr && { error: ghlErr.code }),
        });

        // Clean up HubSpot trigger logs (90 days)
        const { count: hubspotCount, error: hubspotErr } = await supabase
            .from('hubspot_trigger_log')
            .delete({ count: 'exact' })
            .lt('created_at', ninetyDaysAgo);

        results.push({
            table: 'hubspot_trigger_log',
            deleted: hubspotCount || 0,
            ...(hubspotErr && { error: hubspotErr.code }),
        });

        // Clean up workflow execution logs (90 days)
        const { count: workflowCount, error: workflowErr } = await supabase
            .from('workflow_execution_log')
            .delete({ count: 'exact' })
            .lt('created_at', ninetyDaysAgo);

        results.push({
            table: 'workflow_execution_log',
            deleted: workflowCount || 0,
            ...(workflowErr && { error: workflowErr.code }),
        });

        // Clean up completed/failed scheduled calls (30 days)
        const { count: scheduledCount, error: scheduledErr } = await supabase
            .from('scheduled_calls')
            .delete({ count: 'exact' })
            .in('status', ['completed', 'failed'])
            .lt('updated_at', thirtyDaysAgo);

        results.push({
            table: 'scheduled_calls (completed/failed)',
            deleted: scheduledCount || 0,
            ...(scheduledErr && { error: scheduledErr.code }),
        });

        // Clean up webhook deduplication events (14 days)
        // This table grows with every processed webhook event and has no TTL.
        // 14 days is generous — Stripe retries for up to 72 hours, and voice
        // provider webhooks retry for at most a few hours.
        const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const { count: webhookEventsCount, error: webhookEventsErr } = await supabase
            .from('webhook_events')
            .delete({ count: 'exact' })
            .lt('created_at', fourteenDaysAgo);

        results.push({
            table: 'webhook_events',
            deleted: webhookEventsCount || 0,
            ...(webhookEventsErr && { error: webhookEventsErr.code }),
        });

        const { count: rateLimitCount, error: rateLimitErr } = await supabase
            .from('rate_limits')
            .delete({ count: 'exact' })
            .lt('expires_at', now.toISOString());

        results.push({
            table: 'rate_limits',
            deleted: rateLimitCount || 0,
            ...(rateLimitErr && { error: rateLimitErr.code }),
        });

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
