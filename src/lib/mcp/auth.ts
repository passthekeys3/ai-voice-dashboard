/**
 * Sign-in for AI assistants. They send an access token that the user approved on Supabase's
 * OAuth server; tools then run as that user.
 */

import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { withAgency } from '@/lib/auth';
import { createTokenClient } from '@/lib/supabase/server';
import type { AuthUser, Profile } from '@/types';

/** Where users sign in and approve an assistant */
export function authServerUrl(): string {
    return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '')}/auth/v1`;
}

function appUrl(): string {
    return (process.env.NEXT_PUBLIC_APP_URL || 'https://buildvoiceai.com').trim().replace(/\/$/, '');
}

export const mcpUrl = () => `${appUrl()}/api/mcp`;
export const resourceMetadataUrl = () => `${appUrl()}/.well-known/oauth-protected-resource/api/mcp`;

function rejected(): OAuthError {
    return new OAuthError(OAuthErrorCode.InvalidToken, 'Sign in to BuildVoiceAI again to reconnect.');
}

function readClaims(token: string): Record<string, unknown> {
    try {
        return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) ?? {};
    } catch {
        return {};
    }
}

/**
 * Check an access token and load its user. Supabase validates the token, so signed-out and
 * revoked sessions are refused. Only tokens issued to an OAuth client pass: they carry
 * `client_id`, which a normal dashboard session does not have.
 */
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
    const supabase = createTokenClient(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error && !(error.status && error.status >= 400 && error.status < 500)) {
        // Supabase is unreachable. Not the user's fault, so don't tell them to sign in again.
        throw new Error(`Token check failed: ${error.message}`);
    }
    const authUser = data?.user;
    if (error || !authUser?.email) throw rejected();

    // Trustworthy now that Supabase accepted the token
    const { client_id: clientId, exp, iss, sub } = readClaims(token);
    if (typeof clientId !== 'string' || !clientId || typeof exp !== 'number' || iss !== authServerUrl() || sub !== authUser.id) {
        throw rejected();
    }

    const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle();
    if (profileError) throw new Error(`Profile lookup failed: ${profileError.code}`);
    const user = profile && await withAgency(authUser.id, authUser.email, profile as Profile);
    if (!user) throw rejected();

    return { token, clientId, scopes: [], expiresAt: exp, extra: { user } };
}

export function userFrom(authInfo: AuthInfo | undefined): AuthUser {
    const user = authInfo?.extra?.user;
    if (!user) throw new Error('MCP request without a user');
    return user as AuthUser;
}
