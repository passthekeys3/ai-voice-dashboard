import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { waitUntil } from '@vercel/functions';
import { sendVerificationEmail } from '@/lib/auth/verification-email';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { safeParseJson } from '@/lib/validation';

const WINDOW_MS = 15 * 60 * 1000;

async function resend(email: string): Promise<void> {
    const admin = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // Look up by profile rather than listing users. Client portal users are left
    // out: they are invited by their agency, with white-label email.
    const { data: profile, error } = await admin
        .from('profiles')
        .select('id, full_name')
        // Case-insensitive exact match: escape the LIKE wildcards an address can contain
        .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
        .is('client_id', null)
        .limit(1)
        .maybeSingle();
    if (error) console.error('Resend verification lookup error:', error.code);
    if (!profile) return;

    const { data } = await admin.auth.admin.getUserById(profile.id);
    const user = data?.user;
    if (!user?.email || user.email_confirmed_at || user.email.toLowerCase() !== email) return;

    await sendVerificationEmail(admin, { email: user.email, userName: profile.full_name || 'there' });
}

export async function POST(request: NextRequest) {
    const bodyOrError = await safeParseJson(request);
    if (bodyOrError instanceof NextResponse) return bodyOrError;
    const raw: unknown = bodyOrError?.email;

    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) {
        return NextResponse.json({ error: 'Invalid email format' }, { status: 400 });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown';
    const [byIp, byEmail] = await Promise.all([
        checkSharedRateLimit(`resend-verification:ip:${ip}`, { windowMs: WINDOW_MS, maxRequests: 10 }),
        checkSharedRateLimit(`resend-verification:email:${email}`, { windowMs: WINDOW_MS, maxRequests: 3 }),
    ]);
    if (!byIp.allowed || !byEmail.allowed) {
        return NextResponse.json({ error: 'Too many requests. Try again in a few minutes.' }, { status: 429 });
    }

    // Everything that depends on whether the account exists runs after the
    // response, so neither the body nor the timing gives it away.
    waitUntil(resend(email).catch((err) => {
        console.error('Resend verification error:', err instanceof Error ? err.message : 'Unknown error');
    }));

    return NextResponse.json({
        success: true,
        message: 'If that account still needs verifying, we sent a new link.',
    });
}
