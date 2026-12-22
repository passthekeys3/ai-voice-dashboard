/**
 * Voice provider API key resolution.
 *
 * Self-service: client key > agency key > platform key.
 * Managed:      platform key > client key > agency key.
 *
 * A platform key is the agency's own workspace from our Retell pool, or else the shared
 * PLATFORM_*_API_KEY env var. Calls made with one are billed per minute.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { VoiceProvider } from '@/types';
import { decrypt } from '@/lib/crypto';
import { ensureWorkspace, getPoolKey } from '@/lib/providers/retell-pool';

export type KeySource = 'client' | 'agency' | 'platform' | null;

export interface ResolvedApiKeys {
    retell_api_key: string | null;
    vapi_api_key: string | null;
    bland_api_key: string | null;
    elevenlabs_api_key: string | null;
    /** Which source each key came from (useful for billing & debugging) */
    source: {
        retell: KeySource;
        vapi: KeySource;
        bland: KeySource;
        elevenlabs: KeySource;
    };
}

type KeyRow = Partial<Record<`${VoiceProvider}_api_key`, string | null>>;

/**
 * Resolve the voice provider API keys to use for an agency, or one of its clients.
 *
 * @param supabase  Supabase client (user-scoped or service)
 * @param agencyId  The agency ID (always required)
 * @param clientId  Optional client ID; without it, client keys are not considered
 * @param options.sharedKeys  Pass false when listing everything in a workspace: the env keys
 *                            belong to an account that several agencies share
 */
export async function resolveProviderApiKeys(
    supabase: SupabaseClient,
    agencyId: string,
    clientId?: string | null,
    { sharedKeys = true }: { sharedKeys?: boolean } = {},
): Promise<ResolvedApiKeys> {
    const { data: agency } = await supabase
        .from('agencies')
        .select('retell_api_key, vapi_api_key, bland_api_key, elevenlabs_api_key, plan_type')
        .eq('id', agencyId)
        .single();

    let clientKeys: KeyRow | null = null;
    if (clientId) {
        const { data: client } = await supabase
            .from('clients')
            .select('retell_api_key, vapi_api_key, bland_api_key, elevenlabs_api_key')
            .eq('id', clientId)
            .eq('agency_id', agencyId) // Cross-tenant protection
            .single();
        clientKeys = client;
    }

    const isManaged = agency?.plan_type === 'managed';
    const env = (key: string | undefined) => (sharedKeys && key) || null;

    const resolve = async (
        provider: VoiceProvider,
        platformKey: () => string | null | Promise<string | null>,
    ): Promise<{ key: string | null; source: KeySource }> => {
        const platform = async () => {
            const key = await platformKey();
            return key ? { key, source: 'platform' as const } : null;
        };
        // Decrypt handles both encrypted ("enc:...") and legacy plaintext values
        const own = () => {
            const clientKey = clientKeys?.[`${provider}_api_key`];
            if (clientKey) return { key: decrypt(clientKey), source: 'client' as const };
            const agencyKey = (agency as KeyRow | null)?.[`${provider}_api_key`];
            if (agencyKey) return { key: decrypt(agencyKey), source: 'agency' as const };
            return null;
        };
        return (isManaged ? await platform() ?? own() : own() ?? await platform())
            ?? { key: null, source: null };
    };

    const retell = await resolve('retell', async () => await getPoolKey(agencyId) ?? env(process.env.PLATFORM_RETELL_API_KEY));
    const vapi = await resolve('vapi', () => env(process.env.PLATFORM_VAPI_API_KEY));
    const bland = await resolve('bland', () => env(process.env.PLATFORM_BLAND_API_KEY));
    const elevenlabs = await resolve('elevenlabs', () => env(process.env.PLATFORM_ELEVENLABS_API_KEY));

    return {
        retell_api_key: retell.key,
        vapi_api_key: vapi.key,
        bland_api_key: bland.key,
        elevenlabs_api_key: elevenlabs.key,
        source: {
            retell: retell.source,
            vapi: vapi.source,
            bland: bland.source,
            elevenlabs: elevenlabs.source,
        },
    };
}

/**
 * Keys for creating an agent. A managed customer without any key gets a workspace from the
 * pool now, in case the assignment at checkout did not happen.
 */
export async function resolveKeysForNewAgent(
    supabase: SupabaseClient,
    agencyId: string,
    clientId?: string | null,
): Promise<ResolvedApiKeys> {
    const keys = await resolveProviderApiKeys(supabase, agencyId, clientId);
    if (autoSelectProvider(keys)) return keys;
    try {
        if ((await ensureWorkspace(agencyId)).assigned) return await resolveProviderApiKeys(supabase, agencyId, clientId);
    } catch (err) {
        console.error(`Could not assign a workspace to agency ${agencyId}:`, err instanceof Error ? err.message : 'Unknown error');
    }
    return keys;
}

/** What to tell someone who tries to create an agent without a key. */
export function noKeyMessage(planType: string | null | undefined): string {
    return planType === 'managed'
        ? 'Your voice workspace is not ready yet. Please try again later or contact support.'
        : 'No voice provider API key configured. Add a Retell, Vapi, Bland, or ElevenLabs key in Settings.';
}

/**
 * Get a single provider's key from resolved keys.
 */
export function getProviderKey(
    keys: ResolvedApiKeys,
    provider: VoiceProvider,
): string | null {
    switch (provider) {
        case 'retell': return keys.retell_api_key;
        case 'vapi': return keys.vapi_api_key;
        case 'bland': return keys.bland_api_key;
        case 'elevenlabs': return keys.elevenlabs_api_key;
    }
}

/**
 * Auto-select the best available provider from resolved keys.
 * Priority: Retell → Vapi → Bland (same as existing pattern).
 */
export function autoSelectProvider(
    keys: ResolvedApiKeys,
): { provider: VoiceProvider; apiKey: string } | null {
    if (keys.retell_api_key) return { provider: 'retell', apiKey: keys.retell_api_key };
    if (keys.vapi_api_key) return { provider: 'vapi', apiKey: keys.vapi_api_key };
    if (keys.bland_api_key) return { provider: 'bland', apiKey: keys.bland_api_key };
    if (keys.elevenlabs_api_key) return { provider: 'elevenlabs', apiKey: keys.elevenlabs_api_key };
    return null;
}
