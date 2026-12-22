import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { isPlatformAdmin } from '@/lib/admin';

/**
 * Auth-only client — always returns a cookie-based anon-key client.
 * Use this when you need `auth.getUser()` during impersonation
 * (since `createClient()` may return a service client that has no auth session).
 */
export async function createAuthClient() {
    const cookieStore = await cookies();

    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll();
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        );
                    } catch {
                        // The `setAll` method was called from a Server Component.
                        // This can be ignored if you have middleware refreshing sessions.
                    }
                },
            },
        }
    );
}

/**
 * Primary Supabase client used by all pages and API routes.
 *
 * During admin impersonation (`admin_impersonate` cookie set by a signed-in
 * platform admin), returns a service-role client that bypasses RLS — pages and
 * routes still scope data via `user.agency.id` from `getCurrentUser()`.
 *
 * For everyone else, returns a normal cookie-based anon-key client. The cookie
 * alone proves nothing: any visitor can set it by hand.
 */
export async function createClient() {
    const cookieStore = await cookies();
    const authClient = await createAuthClient();

    if (cookieStore.get('admin_impersonate')?.value) {
        const { data: { user } } = await authClient.auth.getUser();
        if (user?.email && isPlatformAdmin(user.email)) {
            return createServiceClient();
        }
    }

    return authClient;
}

/**
 * Client for a request that carries an access token instead of cookies (AI assistants).
 * Row-level security applies as that user. Never reads cookies, so impersonation can't leak in.
 */
export function createTokenClient(accessToken: string) {
    return createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            global: { headers: { Authorization: `Bearer ${accessToken}` } },
            auth: { autoRefreshToken: false, persistSession: false },
        }
    );
}

// Admin client with service role key - use for webhooks and server-side operations
export async function createAdminClient() {
    const cookieStore = await cookies();

    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        {
            cookies: {
                getAll() {
                    return cookieStore.getAll();
                },
                setAll(cookiesToSet) {
                    try {
                        cookiesToSet.forEach(({ name, value, options }) =>
                            cookieStore.set(name, value, options)
                        );
                    } catch {
                        // Ignore in Server Components
                    }
                },
            },
        }
    );
}

// Service client that fully bypasses RLS - use for sync operations
export function createServiceClient() {
    return createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
        {
            auth: {
                autoRefreshToken: false,
                persistSession: false
            }
        }
    );
}
