import { NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { createServiceClient } from '@/lib/supabase/server';

/** Work that must not be repeated (emails, Slack), run once the event is recorded. */
export type AfterRecorded = () => Promise<void>;

/**
 * Run a verified Stripe event at most once to completion.
 *
 * The event is recorded only after `handle` succeeds, so a failure (which throws, and
 * the route turns into a 500) is retried by Stripe instead of being lost. Two deliveries
 * can therefore both run `handle`, so its database writes must be safe to repeat.
 */
export async function processStripeEvent(
    eventId: string,
    handle: () => Promise<AfterRecorded | void>
): Promise<NextResponse> {
    const supabase = createServiceClient();
    const duplicate = () => NextResponse.json({ received: true, duplicate: true });

    const { data: seen, error: readError } = await supabase
        .from('webhook_events')
        .select('event_id')
        .eq('event_id', eventId)
        .maybeSingle();
    if (readError) throw new Error(`Could not check webhook_events: ${readError.code}`);
    if (seen) return duplicate();

    const afterRecorded = await handle();

    const { error: insertError } = await supabase
        .from('webhook_events')
        .insert({ event_id: eventId });
    // Primary key violation: a concurrent delivery finished first and owns the side effects
    if (insertError?.code === '23505') return duplicate();
    if (insertError) throw new Error(`Could not record webhook event: ${insertError.code}`);

    if (afterRecorded) {
        waitUntil(afterRecorded().catch(err => {
            console.error(`Follow-up for Stripe event ${eventId} failed:`, err instanceof Error ? err.message : 'Unknown error');
        }));
    }

    return NextResponse.json({ received: true });
}
