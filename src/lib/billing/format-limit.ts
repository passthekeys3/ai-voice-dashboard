/**
 * Display a plan's agent limit. "Unlimited" is Infinity in tiers.ts, which
 * JSON turns into null on the way to the browser.
 */
export function maxAgentsDisplay(maxAgents: number | null): { value: string; label: string } {
    return maxAgents === null || !Number.isFinite(maxAgents)
        ? { value: '∞', label: 'Unlimited Agents' }
        : { value: String(maxAgents), label: 'Max Agents' };
}
