import crypto from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * Scheduled jobs only run for a caller holding CRON_SECRET (Vercel Cron and Supabase pg_cron).
 * Returns the refusal, or null when the caller may go on. No secret set means nobody may.
 */
export function refuseUnlessCron(request: NextRequest): NextResponse | null {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        console.error('CRON_SECRET not configured - rejecting cron request for security');
        return NextResponse.json({ error: 'Service not configured' }, { status: 503 });
    }

    const expected = Buffer.from(`Bearer ${secret}`);
    const given = Buffer.from(request.headers.get('authorization') ?? '');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return null;
}
