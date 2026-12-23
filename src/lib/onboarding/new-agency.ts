import type { SupabaseClient } from '@supabase/supabase-js';
import { BETA_PRICE_ID, TRIAL_PRICE_ID } from '@/lib/billing/tiers';

/** The free trial a new agency gets: the standard one, or until the beta ends with the beta code */
export interface Trial {
    isBeta: boolean;
    /** Length of the standard trial */
    days: number;
    end: Date;
}

/** Works out the trial for a promo code (or none). `problem` is what to tell the person. */
export function trialFor(promoCode: unknown): Trial | { problem: string } {
    const betaCode = process.env.BETA_PROMO_CODE;
    const isBeta = !!(
        promoCode &&
        typeof promoCode === 'string' &&
        betaCode &&
        promoCode.trim().toLowerCase() === betaCode.trim().toLowerCase()
    );
    if (promoCode && !isBeta) return { problem: 'Invalid promo code' };

    const days = parseInt(process.env.TRIAL_DAYS || '7', 10);
    const betaEnd = process.env.BETA_TRIAL_END_DATE; // e.g. "2026-04-30"
    if (isBeta && betaEnd) {
        const end = new Date(betaEnd + 'T23:59:59.999Z');
        // Past its end date, the code would create an account whose trial is already over
        if (isNaN(end.getTime()) || end.getTime() <= Date.now()) {
            return { problem: 'This promo code has expired. You can still sign up without it for a free trial.' };
        }
        return { isBeta, days, end };
    }

    const end = new Date();
    end.setDate(end.getDate() + days);
    return { isBeta, days, end };
}

/** Creates the agency with its trial running. Returns its id, or the error code. */
export async function createAgency(supabase: SupabaseClient, name: string, trial: Trial): Promise<{ id: string } | { error: string }> {
    const base = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'agency';

    for (let attempt = 1; ; attempt++) {
        const { data, error } = await supabase
            .from('agencies')
            .insert({
                name,
                slug: `${base}-${Math.random().toString(36).slice(2, 10)}`,
                branding: {
                    primary_color: '#0f172a',
                    secondary_color: '#1e293b',
                    accent_color: '#3b82f6',
                    company_name: name,
                },
                subscription_status: 'trialing',
                subscription_current_period_end: trial.end.toISOString(),
                // Full Agency access until the trial (or beta) ends
                subscription_price_id: trial.isBeta ? BETA_PRICE_ID : TRIAL_PRICE_ID,
                beta_ends_at: trial.end.toISOString(),
                ...(trial.isBeta ? { is_beta: true } : {}),
            })
            .select()
            .single();

        if (!error && data) return { id: data.id };
        // The slug was taken, so try another
        if (error?.code === '23505' && attempt < 3) continue;
        return { error: error?.code ?? 'no row returned' };
    }
}
