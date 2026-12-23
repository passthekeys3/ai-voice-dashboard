import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { resolveProviderApiKeys } from '@/lib/providers/resolve-keys';
import { listVoices } from '@/lib/providers/voices';
import { ServiceError } from '@/lib/service-error';

// GET /api/voices - List available voices from configured providers
export async function GET(request: NextRequest) {
    try {
        const user = await getCurrentUser();
        if (!user) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const keys = await resolveProviderApiKeys(createServiceClient(), user.agency.id, user.client?.id);
        // ?provider= limits the list to one provider's voices
        const data = await listVoices(keys, request.nextUrl.searchParams.get('provider'));
        return NextResponse.json({ data });
    } catch (error) {
        if (error instanceof ServiceError) return error.toResponse();
        console.error('Error fetching voices:', error instanceof Error ? error.message : 'Unknown error');
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
