/**
 * What a visitor already told us before signing up: the agent they described on the homepage
 * and the plan they picked. Kept in sessionStorage until the account exists, then in the
 * person's own auth metadata, so it survives confirming their email on another device.
 */

import type { PlanTier, PlanType } from '@/types/database';

export const MAX_INTENT_PROMPT = 500;
const STORAGE_KEY = 'signup_intent';

const TIERS: PlanTier[] = ['starter', 'growth', 'agency'];

export interface PlanChoice {
    tier: PlanTier;
    interval: 'monthly' | 'yearly';
    planType: PlanType;
}

export interface SignupIntent {
    builder_prompt?: string;
    plan_choice?: PlanChoice;
}

function cleanPlan(value: unknown): PlanChoice | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const { tier, interval, planType } = value as Record<string, unknown>;
    if (!TIERS.includes(tier as PlanTier)) return undefined;
    return {
        tier: tier as PlanTier,
        interval: interval === 'yearly' ? 'yearly' : 'monthly',
        planType: planType === 'managed' ? 'managed' : 'self_service',
    };
}

/** Keep only known, valid fields. Use on anything read from a request, metadata or storage. */
export function cleanIntent(value: unknown): SignupIntent {
    if (!value || typeof value !== 'object') return {};
    const { builder_prompt, plan_choice } = value as Record<string, unknown>;
    const prompt = typeof builder_prompt === 'string' ? builder_prompt.trim().slice(0, MAX_INTENT_PROMPT) : '';
    const plan = cleanPlan(plan_choice);
    return {
        ...(prompt ? { builder_prompt: prompt } : {}),
        ...(plan ? { plan_choice: plan } : {}),
    };
}

/** Sign-up link that carries a plan. */
export function planHref({ tier, interval, planType }: PlanChoice): string {
    const params = new URLSearchParams({ plan: tier });
    if (interval === 'yearly') params.set('billing', 'yearly');
    if (planType === 'managed') params.set('type', 'managed');
    return `/signup?${params}`;
}

export function planFromSearch(search: string): PlanChoice | undefined {
    const params = new URLSearchParams(search);
    return cleanPlan({ tier: params.get('plan'), interval: params.get('billing'), planType: params.get('type') });
}

// Browser only. Storage can be blocked, and losing the intent must never break sign-up.

export function readIntent(): SignupIntent {
    try {
        return cleanIntent(JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}'));
    } catch {
        return {};
    }
}

/** Merge into what is stored. Pass undefined for a field to forget it. */
export function rememberIntent(update: SignupIntent): SignupIntent {
    const next = cleanIntent({ ...readIntent(), ...update });
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch { /* blocked */ }
    return next;
}

export function forgetIntent(): void {
    try {
        sessionStorage.removeItem(STORAGE_KEY);
    } catch { /* blocked */ }
}
