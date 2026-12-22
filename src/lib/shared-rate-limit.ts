import { createHash } from 'crypto';
import { checkRateLimit, type RateLimitConfig, type RateLimitResult } from '@/lib/rate-limit';
import { createServiceClient } from '@/lib/supabase/server';

const TIMEOUT_MS = 2000;

/**
 * Rate limit counted in the database, so it holds across servers and restarts.
 * Use it for anything that costs money or sends email. If the database can't
 * answer, the per-server limit applies instead.
 */
export async function checkSharedRateLimit(
    identifier: string,
    config: RateLimitConfig
): Promise<RateLimitResult> {
    let failure: string;
    try {
        const { data, error } = await createServiceClient()
            .rpc('check_rate_limit', {
                p_key: createHash('sha256').update(identifier).digest('hex'),
                p_window_seconds: Math.ceil(config.windowMs / 1000),
            })
            .abortSignal(AbortSignal.timeout(TIMEOUT_MS));

        const row = data?.[0];
        if (!error && Number.isInteger(row?.hits) && Number.isInteger(row?.reset_seconds)) {
            return {
                allowed: row.hits <= config.maxRequests,
                remaining: Math.max(0, config.maxRequests - row.hits),
                resetTime: Date.now() + row.reset_seconds * 1000,
            };
        }
        failure = error ? error.code || error.message : 'no row returned';
    } catch (err) {
        failure = err instanceof Error ? err.message : 'Unknown error';
    }

    console.error('Shared rate limit unavailable:', failure);
    return checkRateLimit(identifier, config);
}
