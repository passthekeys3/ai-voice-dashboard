/**
 * For the endpoints anyone can call with just an email address (resend verification, forgot
 * password). They answer the same whether or not the address has an account.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { normalizeLoginEmail } from '@/lib/auth/login-email';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { safeParseJson } from '@/lib/validation';
import type { Profile } from '@/types';

const WINDOW_MS = 15 * 60 * 1000;

/** The address in the request, or the response to refuse it with. `name` keeps each endpoint's limits apart. */
export async function readEmailRequest(request: NextRequest, name: string): Promise<string | NextResponse> {
    const body = await safeParseJson(request);
    if (body instanceof NextResponse) return body;

    const email = normalizeLoginEmail(body?.email);
    if (!email) return NextResponse.json({ error: 'Invalid email format' }, { status: 400 });

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        request.headers.get('x-real-ip') ||
        'unknown';
    const [byIp, byEmail] = await Promise.all([
        checkSharedRateLimit(`${name}:ip:${ip}`, { windowMs: WINDOW_MS, maxRequests: 10 }),
        checkSharedRateLimit(`${name}:email:${email}`, { windowMs: WINDOW_MS, maxRequests: 3 }),
    ]);
    if (!byIp.allowed || !byEmail.allowed) {
        return NextResponse.json({ error: 'Too many requests. Try again in a few minutes.' }, { status: 429 });
    }
    return email;
}

/** The login and profile behind an address, or null. */
export async function findLogin(
    admin: SupabaseClient,
    email: string
): Promise<{ user: User & { email: string }; profile: Profile } | null> {
    // Look up by profile rather than listing users
    const { data: profile, error } = await admin
        .from('profiles')
        .select('*')
        // Case-insensitive exact match: escape the LIKE wildcards an address can contain
        .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
        .limit(1)
        .maybeSingle();
    if (error) console.error('Login lookup by email failed:', error.code);
    if (!profile) return null;

    const { data } = await admin.auth.admin.getUserById(profile.id);
    const user = data?.user;
    if (user?.email?.toLowerCase() !== email) return null;
    return { user: user as User & { email: string }, profile: profile as Profile };
}
