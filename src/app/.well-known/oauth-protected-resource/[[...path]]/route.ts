import { NextResponse } from 'next/server';
import { authServerUrl, mcpUrl } from '@/lib/mcp/auth';

/**
 * Tells an AI assistant where to sign in (RFC 9728). Assistants look at the plain path and at
 * the path with the MCP address appended.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
    const path = (await params).path?.join('/');
    if (path && path !== 'api/mcp') return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json({
        resource: mcpUrl(),
        resource_name: 'BuildVoiceAI',
        authorization_servers: [authServerUrl()],
        bearer_methods_supported: ['header'],
    }, { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=3600' } });
}
