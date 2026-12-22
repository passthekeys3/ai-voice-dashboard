import { checkSharedRateLimit } from '@/lib/shared-rate-limit';

// Per agency, on top of the proxy's per-IP limits. Every generation costs us an AI request.
const BURST = { windowMs: 60 * 1000, maxRequests: 10 };
const DAILY = { windowMs: 24 * 60 * 60 * 1000, maxRequests: 200 };

/** Counts one agent builder generation. Returns what to tell the user when the agency is over its limit. */
export async function checkBuilderLimit(agencyId: string): Promise<{ message: string; retryAfterSeconds: number } | null> {
    if (!(await checkSharedRateLimit(`agent-builder:burst:${agencyId}`, BURST)).allowed) {
        return { message: 'Slow down — too many requests. Please wait a moment.', retryAfterSeconds: 60 };
    }
    if (!(await checkSharedRateLimit(`agent-builder:daily:${agencyId}`, DAILY)).allowed) {
        return { message: 'Daily AI usage limit reached. Limits reset every 24 hours.', retryAfterSeconds: 3600 };
    }
    return null;
}
