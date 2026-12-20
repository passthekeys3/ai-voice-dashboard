/**
 * Live booking tool endpoint, called by the voice provider DURING a call.
 *
 * - Retell custom function: body { name, args, call }, answer any 2xx JSON.
 * - Vapi function tool: body { message: { type: 'tool-calls', toolCallList } },
 *   answer 200 with { results: [{ toolCallId, result }] }.
 *
 * Authenticated by the per-agent secret in ?key=, set when the agency turned
 * live booking on for the agent.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validation';
import { runBookingTool, secretMatches, type LiveBookingSettings } from '@/lib/booking/live-booking';
import { bookingBackendFor } from '@/lib/booking/server';
import { parseToolRequest } from '@/lib/booking/parse';

const UNAVAILABLE = "The calendar can't be reached right now. Apologise and offer to take a message so someone can call back.";

export async function POST(request: NextRequest, { params }: { params: Promise<{ agentId: string }> }) {
    const { agentId } = await params;
    if (!isValidUuid(agentId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    let body: unknown;
    try {
        body = JSON.parse(await request.text());
    } catch {
        return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data: agent } = await supabase
        .from('agents')
        .select('id, name, agency_id, client_id, config')
        .eq('id', agentId)
        .single();

    const settings = (agent?.config as { live_booking?: LiveBookingSettings } | null)?.live_booking;
    if (!agent || !settings?.enabled || !secretMatches(request.nextUrl.searchParams.get('key'), settings.secret)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const parsed = parseToolRequest(body);
    if (!parsed || parsed.calls.length === 0) {
        return NextResponse.json({ error: 'No tool call in request' }, { status: 400 });
    }

    let backend = null;
    try {
        backend = await bookingBackendFor(supabase, agent, settings);
    } catch (err) {
        console.error('[BOOKING] backend setup failed:', err instanceof Error ? err.message : 'Unknown error');
    }

    const results: { id?: string; text: string }[] = [];
    for (const call of parsed.calls) {
        if (!backend) {
            results.push({ id: call.id, text: UNAVAILABLE });
            continue;
        }
        try {
            const text = await runBookingTool(call.name, call.args, { settings, backend, callerPhone: parsed.callerPhone });
            results.push({ id: call.id, text });
        } catch (err) {
            console.error(`[BOOKING] ${call.name} failed for agent ${agentId}:`, err instanceof Error ? err.message : 'Unknown error');
            results.push({ id: call.id, text: UNAVAILABLE });
        }
    }

    if (parsed.format === 'vapi') {
        return NextResponse.json({ results: results.map(r => ({ toolCallId: r.id, result: r.text })) });
    }
    return NextResponse.json({ result: results[0].text });
}
