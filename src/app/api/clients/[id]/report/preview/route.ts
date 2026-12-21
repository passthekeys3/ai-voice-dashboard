import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { internalError, withErrorHandling } from '@/lib/api/response';
import { authorizeReportClient } from '@/lib/reports/access';
import { loadClientReportData, renderClientReport } from '@/lib/reports/build';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// GET /api/clients/[id]/report/preview - last month's report as HTML (unsubscribe link inert)
export const GET = withErrorHandling(async (_request: NextRequest, context?: RouteParams) => {
    const auth = await authorizeReportClient(context?.params);
    if (auth.response) return auth.response;
    const { user, client } = auth;

    try {
        const data = await loadClientReportData({
            supabase: createServiceClient(),
            client: { id: client.id, name: client.name },
            agency: user.agency,
            now: new Date(),
        });
        const { email } = renderClientReport({ data, client: { id: client.id, name: client.name } });
        return new NextResponse(email.html, {
            headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
    } catch (err) {
        console.error('[CLIENT REPORTS] Preview failed:', err instanceof Error ? err.message : 'Unknown error');
        return internalError('Could not build the preview');
    }
});
