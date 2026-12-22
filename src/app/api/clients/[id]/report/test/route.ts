import { NextRequest } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { apiError, apiSuccess, externalServiceError, forbidden, internalError, rateLimited, withErrorHandling } from '@/lib/api/response';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { sendEmail } from '@/lib/email/send';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { authorizeReportClient } from '@/lib/reports/access';
import { loadClientReportData, renderClientReport } from '@/lib/reports/build';

interface RouteParams {
    params: Promise<{ id: string }>;
}

const TEST_SEND_LIMIT = { windowMs: 60 * 60 * 1000, maxRequests: 5 }; // 5 per hour per user

// POST /api/clients/[id]/report/test - send last month's report, marked [Test], to the signed-in user only
export const POST = withErrorHandling(async (_request: NextRequest, context?: RouteParams) => {
    const auth = await authorizeReportClient(context?.params);
    if (auth.response) return auth.response;
    const { user, client } = auth;

    const denied = checkFeatureAccess(
        user.agency.subscription_price_id,
        user.agency.subscription_status,
        'white_label',
        user.agency.beta_ends_at,
    );
    if (denied) return forbidden(denied);

    const limit = await checkSharedRateLimit(`client-report-test:${user.id}`, TEST_SEND_LIMIT);
    if (!limit.allowed) {
        return rateLimited(
            'You can send up to 5 test reports per hour. Please try again later.',
            Math.max(1, Math.ceil((limit.resetTime - Date.now()) / 1000)),
        );
    }

    if (!process.env.ENCRYPTION_KEY) {
        return apiError('INTERNAL_ERROR', 'Report emails are not configured on this server');
    }

    try {
        const data = await loadClientReportData({
            supabase: createServiceClient(),
            client: { id: client.id, name: client.name },
            agency: user.agency,
            now: new Date(),
        });
        const { email } = renderClientReport({
            data,
            client: { id: client.id, name: client.name },
            test: true,
            recipientEmail: user.email,
        });
        const sent = await sendEmail({
            to: user.email,
            subject: email.subject,
            html: email.html,
            text: email.text,
            fromName: data.identity.fromName,
            replyTo: data.identity.replyTo,
        });
        if (!sent) return externalServiceError('the email service', 'Could not send the test email');
        return apiSuccess({ sentTo: user.email });
    } catch (err) {
        console.error('[CLIENT REPORTS] Test send failed:', err instanceof Error ? err.message : 'Unknown error');
        return internalError('Could not send the test report');
    }
});
