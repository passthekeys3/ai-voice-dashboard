import { NextRequest } from 'next/server';
import { getCurrentUser, isAgencyAdmin } from '@/lib/auth';
import { callForClient, createCallsReader } from '@/lib/calls/client-view';
import { phoneSearchDigits } from '@/lib/calls/display';
import { getUserPermissions } from '@/lib/permissions';
import {
    unauthorized,
    badRequest,
    databaseError,
    apiSuccessPaginated,
    withErrorHandling,
} from '@/lib/api/response';

export const GET = withErrorHandling(async (request: NextRequest) => {
    const user = await getCurrentUser();
    if (!user) {
        return unauthorized();
    }

    const { searchParams } = new URL(request.url);
    const agentId = searchParams.get('agent_id');
    const clientId = searchParams.get('client_id');
    const status = searchParams.get('status');
    const search = searchParams.get('search')?.trim();
    const dateFrom = searchParams.get('date_from');
    const dateTo = searchParams.get('date_to');
    const parsedLimit = parseInt(searchParams.get('limit') || '50');
    const limit = Math.min(isNaN(parsedLimit) || parsedLimit < 1 ? 50 : parsedLimit, 100);
    const parsedOffset = parseInt(searchParams.get('offset') || '0');
    const offset = Math.max(isNaN(parsedOffset) ? 0 : parsedOffset, 0);
    if (offset > 10_000) {
        return badRequest('Offset exceeds maximum of 10,000. Please narrow your search using filters.');
    }

    // A client login that isn't attached to a client has nothing to see
    if (!isAgencyAdmin(user) && !user.client) {
        return apiSuccessPaginated([], { total: 0, page: 1, perPage: limit, totalPages: 0 });
    }
    const permissions = getUserPermissions(user);
    const supabase = await createCallsReader(user);

    // Get agent IDs for this agency first
    const { data: agentIds } = await supabase
        .from('agents')
        .select('id')
        .eq('agency_id', user.agency.id);

    let query = supabase
        .from('calls')
        .select('*, agents(name, provider), clients(name)', { count: 'exact' })
        .order('started_at', { ascending: false })
        .range(offset, offset + limit - 1);

    // Filter by agency through agents table
    // SECURITY: If no agents exist, return empty result to prevent unscoped query
    if (!agentIds || agentIds.length === 0) {
        return apiSuccessPaginated([], {
            total: 0,
            page: 1,
            perPage: limit,
            totalPages: 0,
        });
    }
    query = query.in('agent_id', agentIds.map(a => a.id));

    // Client users only see their calls
    if (!isAgencyAdmin(user) && user.client) {
        query = query.eq('client_id', user.client.id);
    } else if (clientId) {
        // Validate that the requested client_id belongs to this agency
        const { data: client } = await supabase
            .from('clients')
            .select('id')
            .eq('id', clientId)
            .eq('agency_id', user.agency.id)
            .single();

        if (!client) {
            // Silently ignore invalid client_id filter instead of exposing it doesn't exist
            // This prevents enumeration attacks
        } else {
            query = query.eq('client_id', clientId);
        }
    }

    if (agentId) {
        // Validate that the requested agent_id belongs to this agency
        const agentExists = agentIds?.some(a => a.id === agentId);
        if (agentExists) {
            query = query.eq('agent_id', agentId);
        }
        // Silently ignore invalid agent_id to prevent enumeration
    }

    if (status) {
        if (typeof status !== 'string' || status.length > 50) {
            return badRequest('Invalid status filter');
        }
        query = query.eq('status', status);
    }

    // Date range filter
    if (dateFrom) {
        query = query.gte('started_at', `${dateFrom}T00:00:00.000Z`);
    }
    if (dateTo) {
        query = query.lte('started_at', `${dateTo}T23:59:59.999Z`);
    }

    // Text search across phone numbers, status, agent name, and transcript
    if (search) {
        // Sanitize search to prevent PostgREST filter injection via .or() string interpolation.
        // Commas separate conditions and parentheses form nested expressions in PostgREST syntax.
        // Also escape SQL LIKE wildcards (%, _) to prevent unintended pattern matching.
        const sanitizedSearch = search
            .replace(/[,().]/g, '')
            .replace(/[%_\\]/g, c => `\\${c}`);
        if (sanitizedSearch) {
            // Keep ilike for short indexed fields (phone numbers, status)
            const numberSearch = phoneSearchDigits(search) ?? sanitizedSearch;
            const orConditions = [
                `from_number.ilike.%${numberSearch}%`,
                `to_number.ilike.%${numberSearch}%`,
                `status.ilike.%${sanitizedSearch}%`,
            ];

            // Full-text search on transcript using tsvector + GIN index
            // plfts uses plainto_tsquery which handles natural language input
            // and automatically ANDs multiple terms (no manual tsquery building needed)
            // Not for clients who may not read transcripts: a match would reveal what was said
            if (permissions.show_transcripts) {
                orConditions.push(`transcript_search.plfts.${sanitizedSearch}`);
            }

            // Find agents matching the search term (for agent name search)
            const matchingAgentIds = agentIds
                ? (await supabase
                    .from('agents')
                    .select('id')
                    .eq('agency_id', user.agency.id)
                    .ilike('name', `%${sanitizedSearch}%`)
                  ).data?.map(a => a.id) || []
                : [];

            if (matchingAgentIds.length > 0) {
                orConditions.push(`agent_id.in.(${matchingAgentIds.join(',')})`);
            }

            // Agencies can also search by client. A client only ever sees their own calls.
            if (isAgencyAdmin(user)) {
                const { data: matchingClients } = await supabase
                    .from('clients')
                    .select('id')
                    .eq('agency_id', user.agency.id)
                    .ilike('name', `%${sanitizedSearch}%`);
                if (matchingClients?.length) {
                    orConditions.push(`client_id.in.(${matchingClients.map(c => c.id).join(',')})`);
                }
            }

            query = query.or(orConditions.join(','));
        }
    }

    const { data: calls, error, count } = await query;

    if (error) {
        return databaseError(error);
    }

    const rows = calls || [];
    return apiSuccessPaginated(isAgencyAdmin(user) ? rows : rows.map((c) => callForClient(c, permissions)), {
        total: count || 0,
        page: Math.floor(offset / limit) + 1,
        perPage: limit,
        totalPages: Math.ceil((count || 0) / limit),
    });
});
