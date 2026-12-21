import { NextRequest } from 'next/server';
import { apiSuccess, badRequest, databaseError, forbidden, withErrorHandling } from '@/lib/api/response';
import { checkFeatureAccess } from '@/lib/billing/tiers';
import { authorizeReportClient } from '@/lib/reports/access';
import { MAX_REPORT_RECIPIENTS, normalizeRecipients } from '@/lib/reports/recipients';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// GET /api/clients/[id]/report - current report settings, suggested recipients, last send
export const GET = withErrorHandling(async (_request: NextRequest, context?: RouteParams) => {
    const auth = await authorizeReportClient(context?.params);
    if (auth.response) return auth.response;
    const { user, client, supabase } = auth;

    const recipients = client.report_recipients ?? [];

    const { data: admins } = await supabase
        .from('profiles')
        .select('email')
        .eq('client_id', client.id)
        .eq('agency_id', user.agency.id)
        .eq('role', 'client_admin');

    const candidates = [client.email, ...(admins ?? []).map((a: { email: string | null }) => a.email)]
        .filter((e): e is string => Boolean(e));
    const suggestions = normalizeRecipients(candidates).valid.filter((e) => !recipients.includes(e));

    const { data: lastSend } = await supabase
        .from('client_report_sends')
        .select('period_start, status, sent_count, created_at')
        .eq('client_id', client.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    return apiSuccess({
        enabled: client.report_enabled === true,
        recipients,
        suggestions,
        lastSend: lastSend ?? null,
    });
});

// PATCH /api/clients/[id]/report - { enabled?, recipients? }
export const PATCH = withErrorHandling(async (request: NextRequest, context?: RouteParams) => {
    const auth = await authorizeReportClient(context?.params);
    if (auth.response) return auth.response;
    const { user, client, supabase } = auth;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return badRequest('Invalid request body');
    }
    const { enabled, recipients: rawRecipients } = body as { enabled?: unknown; recipients?: unknown };

    if (enabled !== undefined && typeof enabled !== 'boolean') {
        return badRequest('enabled must be true or false');
    }
    if (
        rawRecipients !== undefined &&
        typeof rawRecipients !== 'string' &&
        !(Array.isArray(rawRecipients) && rawRecipients.every((r) => typeof r === 'string'))
    ) {
        return badRequest('recipients must be a list of email addresses');
    }

    let recipients = client.report_recipients ?? [];
    if (rawRecipients !== undefined) {
        const { valid, invalid } = normalizeRecipients(rawRecipients as string | string[]);
        if (invalid.length > 0) {
            return badRequest(`Not a valid email address: ${invalid.slice(0, 5).join(', ')}${invalid.length > 5 ? '…' : ''}`);
        }
        if (valid.length > MAX_REPORT_RECIPIENTS) {
            return badRequest(`You can add up to ${MAX_REPORT_RECIPIENTS} recipients`);
        }
        recipients = valid;
    }

    const wasEnabled = client.report_enabled === true;
    const nextEnabled = enabled ?? wasEnabled;

    if (nextEnabled && recipients.length === 0) {
        return badRequest('Add at least one recipient before turning on the monthly report');
    }

    if (nextEnabled && !wasEnabled) {
        const denied = checkFeatureAccess(
            user.agency.subscription_price_id,
            user.agency.subscription_status,
            'white_label',
            user.agency.beta_ends_at,
        );
        if (denied) return forbidden(denied);
    }

    const { error } = await supabase
        .from('clients')
        .update({ report_enabled: nextEnabled, report_recipients: recipients })
        .eq('id', client.id)
        .eq('agency_id', user.agency.id);
    if (error) return databaseError(error);

    return apiSuccess({ enabled: nextEnabled, recipients });
});
