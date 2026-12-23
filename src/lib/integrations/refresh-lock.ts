/**
 * Run one token refresh at a time per refresh token. Callers holding the same token share
 * the result, because most providers accept a refresh token only once. Callers holding a
 * different token must never share it: that token belongs to another customer.
 */
const inFlight = new Map<string, Promise<unknown>>();

export function refreshOnce<T>(provider: string, refreshToken: string, refresh: () => Promise<T>): Promise<T> {
    const key = `${provider}:${refreshToken}`;
    const running = inFlight.get(key);
    if (running) return running as Promise<T>;

    const started = refresh().finally(() => inFlight.delete(key));
    inFlight.set(key, started);
    return started;
}
