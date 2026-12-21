import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validation';
import { verifyUnsubscribeToken } from '@/lib/reports/unsubscribe';

/**
 * Unsubscribe an address from a client's monthly report.
 *
 * POST only. Mail apps send an RFC 8058 one-click POST (body `List-Unsubscribe=One-Click`)
 * to the URL in the List-Unsubscribe header, and the confirmation page posts a form here.
 * There is deliberately no GET handler: link scanners fetch URLs in emails and must not
 * unsubscribe anyone. The signed token proves the link was sent to this address.
 */
export async function POST(request: NextRequest) {
    const params = request.nextUrl.searchParams;
    let form: FormData | null = null;
    try {
        form = await request.formData();
    } catch {
        // No form body (or not a form content type): the query string is enough.
    }
    const field = (name: string) => params.get(name) ?? (form?.get(name) as string | null) ?? '';

    const clientId = field('c');
    const email = field('e').trim().toLowerCase();
    const token = field('t');

    if (!isValidUuid(clientId) || !email || !verifyUnsubscribeToken(clientId, email, token)) {
        return NextResponse.json({ error: 'Invalid or expired unsubscribe link' }, { status: 400 });
    }

    const supabase = createServiceClient();
    const { data: client, error } = await supabase
        .from('clients')
        .select('report_recipients')
        .eq('id', clientId)
        .maybeSingle();

    if (error) {
        console.error('[REPORT UNSUBSCRIBE] Read failed:', error.code);
        return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
    }

    // A deleted client has nothing left to unsubscribe from; treat it as done.
    const current: string[] = client?.report_recipients ?? [];
    const remaining = current.filter((r) => r.toLowerCase() !== email);
    if (client && remaining.length !== current.length) {
        const { error: updateError } = await supabase
            .from('clients')
            .update({ report_recipients: remaining })
            .eq('id', clientId);
        if (updateError) {
            console.error('[REPORT UNSUBSCRIBE] Update failed:', updateError.code);
            return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
        }
    }

    if (form?.get('source') === 'page') {
        return NextResponse.redirect(new URL('/report-unsubscribe?done=1', request.url), 303);
    }
    return NextResponse.json({ ok: true });
}
