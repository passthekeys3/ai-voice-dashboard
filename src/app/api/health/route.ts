import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';

// Public liveness + database check for uptime monitors (UptimeRobot, Better Stack, ...).
// Returns 200 {status:'ok'} when the database answers, 503 {status:'degraded'} otherwise.
// It never returns error details, so nothing internal leaks.

export const dynamic = 'force-dynamic';

const DB_TIMEOUT_MS = 4000;

const NO_STORE = { 'Cache-Control': 'no-store' };

async function checkDatabase(): Promise<boolean> {
    try {
        const supabase = await createServiceClient();
        const query = supabase.from('agencies').select('id').limit(1);
        const timeout = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), DB_TIMEOUT_MS)
        );
        const { error } = await Promise.race([query, timeout]);
        return !error;
    } catch {
        return false;
    }
}

export async function GET() {
    const started = Date.now();
    const database = await checkDatabase();
    const body = {
        status: database ? 'ok' : 'degraded',
        checks: { database: database ? 'ok' : 'fail' },
        latencyMs: Date.now() - started,
    };
    return NextResponse.json(body, { status: database ? 200 : 503, headers: NO_STORE });
}

export const HEAD = async () => {
    const database = await checkDatabase();
    return new NextResponse(null, { status: database ? 200 : 503, headers: NO_STORE });
};
