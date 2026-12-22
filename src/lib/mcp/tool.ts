import type { McpServer, ToolAnnotations } from '@modelcontextprotocol/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { isAgencyAdmin } from '@/lib/auth';
import { checkFeatureAccess, isSubscriptionActive, type TierFeature } from '@/lib/billing/tiers';
import { ServiceError } from '@/lib/service-error';
import type { AuthUser } from '@/types';

export interface ToolContext {
    user: AuthUser;
    /** Reads as the signed-in user: row-level security applies */
    db: SupabaseClient;
    /**
     * Bypasses row-level security. For writes, and for the clients and agencies tables, which
     * hold provider keys that assistants must not reach. Always filter by the user's agency.
     */
    service: SupabaseClient;
}

/** Stores require all four on every tool */
type Annotations = Required<Pick<ToolAnnotations, 'readOnlyHint' | 'destructiveHint' | 'openWorldHint' | 'idempotentHint'>>;

export const READ_ONLY: Annotations = {
    readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true,
};

interface ToolDefinition<S extends z.ZodObject> {
    name: string;
    title: string;
    description: string;
    input: S;
    annotations: Annotations;
    run: (args: z.output<S>, ctx: ToolContext) => Promise<Record<string, unknown>>;
}

function errorResult(text: string) {
    return { content: [{ type: 'text' as const, text }], isError: true };
}

export function addTool<S extends z.ZodObject>(server: McpServer, ctx: ToolContext, tool: ToolDefinition<S>): void {
    const { name, title, description, input, annotations, run } = tool;
    const handler = async (args: z.output<S>) => {
        try {
            checkAccount(ctx.user);
            const data = await run(args, ctx);
            return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
        } catch (error) {
            if (error instanceof ServiceError) return errorResult(error.message);
            console.error(`MCP tool ${name} failed:`, error instanceof Error ? error.message : 'Unknown error');
            return errorResult('Something went wrong in BuildVoiceAI. Please try again.');
        }
    };
    server.registerTool(
        name,
        { title, description, inputSchema: input as z.ZodObject, annotations: { title, ...annotations } },
        handler as (args: Record<string, unknown>) => ReturnType<typeof handler>,
    );
}

/** Same people and accounts as the agency dashboard */
function checkAccount(user: AuthUser): void {
    if (!isAgencyAdmin(user)) {
        throw new ServiceError(403, 'This connection only works with agency accounts, not client portal logins.');
    }
    const { subscription_status, subscription_price_id, beta_ends_at } = user.agency;
    if (isSubscriptionActive(subscription_status, subscription_price_id, beta_ends_at)) {
        throw new ServiceError(403, 'This BuildVoiceAI account is not active, so its data is not available here.');
    }
}

/** The dashboard's message suggests upgrading, which assistant stores do not allow in tool output. */
export function requireFeature(user: AuthUser, feature: TierFeature, label: string): void {
    const { subscription_price_id, subscription_status, beta_ends_at } = user.agency;
    if (checkFeatureAccess(subscription_price_id, subscription_status, feature, beta_ends_at)) {
        throw new ServiceError(403, `${label} not available on this BuildVoiceAI account.`);
    }
}

/** Throws a plain message when a query failed. */
export function rowsOrThrow<T>({ data, error }: { data: T | null; error: { code?: string } | null }, what: string): T {
    if (error || data === null) {
        console.error(`MCP query failed (${what}):`, error?.code);
        throw new ServiceError(500, `Could not load ${what}. Please try again.`);
    }
    return data;
}
