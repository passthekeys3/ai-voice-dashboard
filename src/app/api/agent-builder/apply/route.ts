import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { createAgentFromDraft } from '@/lib/agents/create-from-draft';
import { ServiceError } from '@/lib/service-error';
import { withErrorHandling } from '@/lib/api/response';

// POST /api/agent-builder/apply - Create agent + optional workflows
export const POST = withErrorHandling(async (request: NextRequest) => {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!isAgencyAdmin(user)) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        let body;
        try {
            body = await request.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
        }

        const data = await createAgentFromDraft(await createClient(), user, body);
        return NextResponse.json({ data }, { status: 201 });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error in agent-builder apply:', error instanceof Error ? error.message : error);
        return NextResponse.json(
            { error: 'Internal server error' },
            { status: 500 }
        );
    }
});
