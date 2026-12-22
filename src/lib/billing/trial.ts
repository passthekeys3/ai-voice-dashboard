const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrialStatus {
    endsAt: string;
    /** Whole days left, rounded up. 0 once the trial has ended. */
    daysLeft: number;
}

/**
 * The free trial an agency is on, or null when it has a real subscription, is
 * in the beta program, or has no trial. An ended trial still returns a status:
 * nothing locks those accounts out, so their stored status stays 'trialing'.
 */
export function getTrialStatus(
    agency: {
        subscription_status?: string | null;
        subscription_id?: string | null;
        subscription_current_period_end?: string | null;
        is_beta?: boolean | null;
    },
    now: Date = new Date(),
): TrialStatus | null {
    if (agency.subscription_status !== 'trialing' || agency.subscription_id || agency.is_beta) return null;
    const endsAt = agency.subscription_current_period_end;
    const end = endsAt ? new Date(endsAt).getTime() : NaN;
    if (!endsAt || Number.isNaN(end)) return null;
    return { endsAt, daysLeft: Math.max(0, Math.ceil((end - now.getTime()) / DAY_MS)) };
}

/** "5 days left in your free trial" */
export function trialHeadline({ daysLeft }: TrialStatus): string {
    if (daysLeft === 0) return 'Your free trial has ended';
    return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in your free trial`;
}
