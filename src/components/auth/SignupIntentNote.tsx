import { getTierConfig } from '@/lib/billing/tiers';
import type { SignupIntent } from '@/lib/onboarding/signup-intent';

/** Reminds someone signing up what they already told us, so they know it isn't lost. */
export function SignupIntentNote({ intent }: { intent: SignupIntent }) {
    const { builder_prompt: prompt, plan_choice: plan } = intent;
    const config = plan && getTierConfig(plan.tier, plan.planType);
    if (!prompt && !config) return null;

    return (
        <div className="mb-6 space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
            {prompt && (
                <p>
                    <span className="font-medium">We&apos;ll build your agent next: </span>
                    <span className="line-clamp-2 text-muted-foreground">{prompt}</span>
                </p>
            )}
            {plan && config && (
                <p>
                    <span className="font-medium">
                        {config.displayName}{plan.planType === 'managed' ? ' (managed)' : ''}, {plan.interval === 'yearly'
                            ? `$${config.yearlyPrice}/year`
                            : `$${config.monthlyPrice}/month`}.
                    </span>{' '}
                    <span className="text-muted-foreground">
                        We&apos;ll save your pick. You only pay if you subscribe.
                    </span>
                </p>
            )}
        </div>
    );
}
