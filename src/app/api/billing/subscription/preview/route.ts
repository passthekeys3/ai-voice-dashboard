import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isBillingAdmin } from '@/lib/auth';
import { withErrorHandling } from '@/lib/api/response';
import { preparePlanChange, previewPlanChange, readPlanChoice } from '@/lib/billing/change-plan';
import { ServiceError } from '@/lib/service-error';
import { getStripe } from '@/lib/stripe';

// POST /api/billing/subscription/preview - What switching to another plan costs today. Changes nothing.
export const POST = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (!isBillingAdmin(user)) {
        return NextResponse.json({ error: 'Only agency admins can manage subscription' }, { status: 403 });
    }
    if (!user.agency.subscription_id) {
        return NextResponse.json({ error: 'No subscription found' }, { status: 400 });
    }

    try {
        const stripe = getStripe();
        const change = await preparePlanChange(stripe, user.agency.subscription_id, readPlanChoice(await request.json()));
        const { dueNowCents, creditCents, prorationDate } = await previewPlanChange(stripe, change);
        return NextResponse.json({ due_now_cents: dueNowCents, credit_cents: creditCents, proration_date: prorationDate });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Could not preview plan change:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: "We couldn't work out the price. Try again in a moment." }, { status: 502 });
    }
});
