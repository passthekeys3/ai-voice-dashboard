interface OnboardingDecisionInput {
    isAdmin: boolean;
    hasProviderKey: boolean;
    /** Agents in the agency. null = unknown (query failed). */
    agentCount: number | null;
    skipped: boolean;
}

/**
 * Decide whether the dashboard home should send an agency admin to the
 * onboarding wizard. A first login (no key, no skip cookie) lands in the wizard.
 * Agencies that already have agents (client-level or platform keys) never do.
 * If the agent count is unknown, behave as if there are none.
 */
export function shouldRedirectToOnboarding(input: OnboardingDecisionInput): boolean {
    const hasAgents = input.agentCount !== null && input.agentCount > 0;
    return input.isAdmin && !input.hasProviderKey && !hasAgents && !input.skipped;
}

/**
 * Sample data is shown only to agency admins who skipped, have no provider key,
 * and are known to have no agents. Unknown counts never show sample data.
 */
export function shouldShowSampleData(input: OnboardingDecisionInput): boolean {
    return input.isAdmin && !input.hasProviderKey && input.agentCount === 0 && input.skipped;
}
