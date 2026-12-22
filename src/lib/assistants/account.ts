import type { SupabaseClient } from '@supabase/supabase-js';
import { withAgency } from '@/lib/auth';
import type { AuthUser, Profile } from '@/types';

/**
 * The signed-in person's own account. Assistants connect to the login itself, so this ignores
 * admin impersonation, which getCurrentUser() applies.
 */
export async function getOwnAccount(authClient: SupabaseClient): Promise<AuthUser | 'signed_out' | 'no_profile'> {
    const { data: { user } } = await authClient.auth.getUser();
    if (!user?.email) return 'signed_out';

    const { data: profile, error } = await authClient.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw new Error(`Profile lookup failed: ${error.code}`);
    if (!profile) return 'no_profile';
    return await withAgency(user.id, user.email, profile as Profile) ?? 'no_profile';
}
