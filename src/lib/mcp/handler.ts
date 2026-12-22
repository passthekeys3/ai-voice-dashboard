/** BuildVoiceAI's MCP server: lets AI assistants use an agency account as the user who signed in. */

import { createMcpHandler, McpServer, requireBearerAuth } from '@modelcontextprotocol/server';
import { checkSharedRateLimit } from '@/lib/shared-rate-limit';
import { createServiceClient, createTokenClient } from '@/lib/supabase/server';
import { userFrom, verifyAccessToken } from './auth';
import { resourceMetadataUrl } from './urls';
import { addReadTools } from './read-tools';
import type { ToolContext } from './tool';
import { addWriteTools } from './write-tools';

/** Per user, on top of the proxy's per-address limit */
const USER_LIMIT = { windowMs: 60 * 1000, maxRequests: 120 };

const server = createMcpHandler(({ authInfo }) => {
    const mcp = new McpServer({ name: 'buildvoiceai', title: 'BuildVoiceAI', version: '1.0.0' });
    const ctx: ToolContext = {
        user: userFrom(authInfo),
        db: createTokenClient(authInfo!.token),
        service: createServiceClient(),
    };
    addReadTools(mcp, ctx);
    addWriteTools(mcp, ctx);
    return mcp;
}, {
    onerror: (error) => console.error('MCP error:', error instanceof Error ? error.message : 'Unknown error'),
});

export async function handleMcpRequest(request: Request): Promise<Response> {
    const auth = await requireBearerAuth({
        verifier: { verifyAccessToken },
        resourceMetadataUrl: resourceMetadataUrl(),
    })(request);
    if (auth instanceof Response) return auth;

    const limit = await checkSharedRateLimit(`mcp:user:${userFrom(auth).id}`, USER_LIMIT);
    if (!limit.allowed) {
        return Response.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers: { 'Retry-After': '60' } });
    }
    return server.fetch(request, { authInfo: auth });
}
