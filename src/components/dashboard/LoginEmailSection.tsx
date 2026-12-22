import { LoginEmailCard } from '@/components/dashboard/LoginEmailCard';
import { isPlatformAdmin } from '@/lib/admin';
import { pendingEmail, usesGoogle } from '@/lib/auth/login-email';
import { createAuthClient } from '@/lib/supabase/server';

/** The signed-in person's own login. Don't show it while impersonating. */
export async function LoginEmailSection() {
    const { data: { user } } = await (await createAuthClient()).auth.getUser();
    if (!user?.email) return null;
    return (
        <LoginEmailCard
            email={user.email}
            pending={pendingEmail(user)?.to ?? null}
            usesGoogle={usesGoogle(user)}
            isPlatformAdmin={isPlatformAdmin(user.email)}
        />
    );
}
