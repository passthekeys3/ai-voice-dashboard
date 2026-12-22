import { NextRequest, NextResponse } from 'next/server';
import { createAuthClient } from '@/lib/supabase/server';
import { isValidUuid } from '@/lib/validation';

interface RouteParams {
    params: Promise<{ clientId: string }>;
}

// DELETE /api/assistants/[clientId] - Disconnect one of the signed-in person's AI assistants
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
    try {
        const { clientId } = await params;
        if (!isValidUuid(clientId)) return NextResponse.json({ error: 'Invalid ID format' }, { status: 400 });

        const supabase = await createAuthClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

        const { error } = await supabase.auth.oauth.revokeGrant({ clientId });
        // Not found means it is already disconnected, which is what was asked for
        if (error && error.code !== 'oauth_consent_not_found') {
            console.error('Assistant disconnect failed:', error.code ?? error.status ?? 'no response');
            return NextResponse.json({ error: 'Could not disconnect. Please try again.' }, { status: 502 });
        }
        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Assistant disconnect error:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Could not disconnect. Please try again.' }, { status: 500 });
    }
}
