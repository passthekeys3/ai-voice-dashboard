/**
 * Sign-in for AI assistants. They send an access token that the user approved on Supabase's
 * OAuth server; tools then run as that user.
 */

import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server';
import { withAgency } from '@/lib/auth';
import { createTokenClient } from '@/lib/supabase/server';
import { authServerUrl } from './urls';
import type { AuthUser, Profile } from '@/types';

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
 * Check an access token and load its user. Supabase validates the token and its session, so
 * expired tokens and disconnected assistants are refused. Only tokens issued to an OAuth client
 * pass: they carry `client_id`, which a normal dashboard session does not have.
 */
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
    const response = await fetch(`${authServerUrl()}/oauth/userinfo`, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '', Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 429 || response.status >= 500) {
        // Supabase is struggling. Not the user's fault, so don't tell them to sign in again.
        throw new Error(`Token check failed: ${response.status}`);
    }
    if (!response.ok) throw rejected();
    const { sub: userId } = await response.json() as { sub?: string };

    // Trustworthy now that Supabase accepted the token
    const { client_id: clientId, email, exp, iss, sub } = readClaims(token);
    if (
        typeof clientId !== 'string' || !clientId || typeof email !== 'string' || !email ||
        typeof exp !== 'number' || iss !== authServerUrl() || !userId || sub !== userId
    ) {
        throw rejected();
    }

    const { data: profile, error: profileError } = await createTokenClient(token)
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();
    if (profileError) throw new Error(`Profile lookup failed: ${profileError.code}`);
    const user = profile && await withAgency(userId, email, profile as Profile);
    if (!user) throw rejected();

    return { token, clientId, scopes: [], expiresAt: exp, extra: { user } };
}

export function userFrom(authInfo: AuthInfo | undefined): AuthUser {
    const user = authInfo?.extra?.user;
    if (!user) throw new Error('MCP request without a user');
    return user as AuthUser;
}
