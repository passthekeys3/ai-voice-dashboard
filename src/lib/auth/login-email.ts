/**
 * Changing the email someone signs in with. The pending request sits in the login's app_metadata,
 * which only the service key can write, so there is one at a time and it can be cancelled.
 * Supabase's own change-email flow isn't used: its messages can't carry an agency's brand.
 */

import crypto from 'crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';

export const LINK_HOURS = 24;

export interface PendingEmail {
    id: string;
    to: string;
    /** Unix milliseconds */
    exp: number;
}

export type LinkAction = 'confirm' | 'cancel';

function key(): string {
    const k = process.env.ENCRYPTION_KEY;
    if (!k) throw new Error('ENCRYPTION_KEY is not configured; cannot sign login email links');
    return k;
}

export function normalizeLoginEmail(raw: unknown): string | null {
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return email.length <= 254 && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) ? email : null;
}

/** "jane@acme.com" -> "j***@acme.com", for the notice to the address being replaced. */
export function maskEmail(email: string): string {
    const at = email.lastIndexOf('@');
    return `${email.slice(0, 1)}***${email.slice(at)}`;
}

function sign(action: LinkAction, userId: string, requestId: string): string {
    return crypto.createHmac('sha256', key()).update(`login-email:${action}:${userId}:${requestId}`).digest('hex');
}

export function linkUrl(baseUrl: string, action: LinkAction, userId: string, requestId: string): string {
    const params = new URLSearchParams({ a: action, u: userId, i: requestId, t: sign(action, userId, requestId) });
    return `${baseUrl.replace(/\/$/, '')}/confirm-email-change?${params}`;
}

/** The request still waiting on this login, or null if there is none or it expired. */
export function pendingEmail(user: Pick<User, 'app_metadata'> | null | undefined): PendingEmail | null {
    const p = user?.app_metadata?.pending_email as Partial<PendingEmail> | null | undefined;
    if (!p || typeof p.id !== 'string' || typeof p.to !== 'string' || typeof p.exp !== 'number') return null;
    return p.exp > Date.now() ? { id: p.id, to: p.to, exp: p.exp } : null;
}

/** Google users may have no password to confirm with. Supabase doesn't say, so this is only for a hint. */
export function usesGoogle(user: Pick<User, 'identities' | 'app_metadata'>): boolean {
    const providers = user.identities?.map((i) => i.provider) ?? user.app_metadata?.providers ?? [];
    return providers.includes('google');
}

export interface EmailLink {
    action: LinkAction;
    userId: string;
    requestId: string;
    token: string;
}

export function parseLink(raw: Record<string, unknown>): EmailLink | null {
    const { a, u, i, t } = raw;
    if (a !== 'confirm' && a !== 'cancel') return null;
    if (typeof u !== 'string' || typeof i !== 'string' || typeof t !== 'string') return null;
    if (!/^[0-9a-f-]{36}$/i.test(u) || !/^[0-9a-f]{32}$/.test(i) || !/^[0-9a-f]{64}$/.test(t)) return null;
    return { action: a, userId: u, requestId: i, token: t };
}

/** The login and request a link belongs to, or null if it is forged, used, replaced or expired. */
export async function resolveLink(
    admin: SupabaseClient,
    link: EmailLink
): Promise<{ user: User & { email: string }; pending: PendingEmail } | null> {
    const expected = Buffer.from(sign(link.action, link.userId, link.requestId), 'hex');
    if (!crypto.timingSafeEqual(expected, Buffer.from(link.token, 'hex'))) return null;

    const { data } = await admin.auth.admin.getUserById(link.userId);
    const user = data?.user;
    const pending = pendingEmail(user);
    if (!user?.email || !pending || pending.id !== link.requestId) return null;
    return { user: user as User & { email: string }, pending };
}

export async function setPendingEmail(admin: SupabaseClient, userId: string, to: string): Promise<PendingEmail | null> {
    const pending = { id: crypto.randomBytes(16).toString('hex'), to, exp: Date.now() + LINK_HOURS * 3600_000 };
    const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { pending_email: pending } });
    if (error) console.error('Saving login email request failed:', error.code ?? error.status);
    return error ? null : pending;
}

/** Supabase merges app_metadata and drops keys set to null. */
export async function clearPendingEmail(admin: SupabaseClient, userId: string): Promise<boolean> {
    const { error } = await admin.auth.admin.updateUserById(userId, { app_metadata: { pending_email: null } });
    if (error) console.error('Clearing login email request failed:', error.code ?? error.status);
    return !error;
}

/** Move the login to the confirmed address, and the copy on the profile with it. */
export async function applyEmailChange(
    admin: SupabaseClient,
    user: { id: string; email: string },
    to: string
): Promise<'changed' | 'taken' | 'failed'> {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
        email: to,
        email_confirm: true,
        app_metadata: { pending_email: null },
    });
    if (error) {
        console.error('Login email change failed:', error.code ?? error.status);
        return await emailInUse(admin, to, user.id) || error.code === 'email_exists' ? 'taken' : 'failed';
    }

    const { error: profileError } = await admin.from('profiles').update({ email: to }).eq('id', user.id);
    if (profileError) {
        // Two different addresses for one person is worse than no change, so put the login back
        console.error('Profile email change failed:', profileError.code);
        const { error: undo } = await admin.auth.admin.updateUserById(user.id, { email: user.email, email_confirm: true });
        if (undo) console.error('Login email rollback failed:', user.id, undo.code ?? undo.status);
        return 'failed';
    }
    return 'changed';
}

export async function emailInUse(admin: SupabaseClient, email: string, exceptUserId: string): Promise<boolean> {
    const { data, error } = await admin
        .from('profiles')
        .select('id')
        // Case-insensitive exact match: escape the LIKE wildcards an address can contain
        .ilike('email', email.replace(/[\\%_]/g, '\\$&'))
        .neq('id', exceptUserId)
        .limit(1);
    if (error) console.error('Login email lookup failed:', error.code);
    return !!data?.length;
}
