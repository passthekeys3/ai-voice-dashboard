/**
 * In-memory rate limiter
 *
 * Counts are per server and reset when it restarts. For anything that costs money
 * or sends email, use checkSharedRateLimit from './shared-rate-limit'.
 *
 * src/proxy.ts imports this, so it must not import Supabase.
 */

// ============================================================================
// Storage
// ============================================================================

interface RateLimitEntry {
    count: number;
    resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();
let lastCleanup = Date.now();
const CLEANUP_INTERVAL_MS = 60_000; // Clean up stale entries every 60 seconds

/**
 * Evict expired rate-limit entries inline.
 * Called on every check to work reliably in serverless (where setInterval never fires).
 */
function evictStaleEntries(): void {
    const now = Date.now();
    if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
    lastCleanup = now;
    for (const [key, entry] of rateLimitStore.entries()) {
        if (entry.resetTime < now) {
            rateLimitStore.delete(key);
        }
    }
}

// ============================================================================
// Types and Configuration
// ============================================================================

export interface RateLimitConfig {
    windowMs: number;  // Time window in milliseconds
    maxRequests: number;  // Max requests per window
}

export interface RateLimitResult {
    allowed: boolean;
    remaining: number;
    resetTime: number;
}

// Preset configurations for different route types
export const RATE_LIMITS = {
    // Strict limit for auth endpoints
    auth: {
        windowMs: 15 * 60 * 1000, // 15 minutes
        maxRequests: 10,
    },
    // Standard API limit
    api: {
        windowMs: 60 * 1000, // 1 minute
        maxRequests: 60,
    },
    // Relaxed limit for dashboard pages
    dashboard: {
        windowMs: 60 * 1000, // 1 minute
        maxRequests: 120,
    },
    // Webhook endpoints (more lenient for automated systems)
    webhook: {
        windowMs: 60 * 1000, // 1 minute
        maxRequests: 200,
    },
    // AI assistants: many users share the assistant's few addresses. The route also limits each user.
    mcp: {
        windowMs: 60 * 1000, // 1 minute
        maxRequests: 1200,
    },
};

// ============================================================================
// Public API
// ============================================================================

/**
 * Check and update rate limit for a given identifier.
 */
export function checkRateLimit(
    identifier: string,
    config: RateLimitConfig
): RateLimitResult {
    evictStaleEntries();
    const now = Date.now();

    let entry = rateLimitStore.get(identifier);

    // Create new entry if doesn't exist or expired
    if (!entry || entry.resetTime < now) {
        entry = {
            count: 0,
            resetTime: now + config.windowMs,
        };
    }

    entry.count++;
    rateLimitStore.set(identifier, entry);

    const allowed = entry.count <= config.maxRequests;
    const remaining = Math.max(0, config.maxRequests - entry.count);

    return {
        allowed,
        remaining,
        resetTime: entry.resetTime,
    };
}

/**
 * Get rate limit key from request (IP + path)
 */
export function getRateLimitKey(ip: string, path: string): string {
    return `${ip}:${path}`;
}
