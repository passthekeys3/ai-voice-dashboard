/**
 * Read voice-provider tool calls (Retell custom function, Vapi function tool).
 */

export interface ToolCall { id?: string; name: string; args: Record<string, unknown> }


function parseArgs(raw: unknown): Record<string, unknown> {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
    if (typeof raw === 'string') {
        try {
            const v = JSON.parse(raw);
            return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
        } catch { return {}; }
    }
    return {};
}

/** Read the tool calls and the caller's number from either provider's payload */
export function parseToolRequest(body: unknown): { format: 'vapi' | 'retell'; calls: ToolCall[]; callerPhone?: string } | null {
    if (!body || typeof body !== 'object') return null;
    const b = body as Record<string, unknown>;
    const message = b.message as Record<string, unknown> | undefined;
    if (message && message.type === 'tool-calls') {
        const list = Array.isArray(message.toolCallList)
            ? message.toolCallList
            : Array.isArray(message.toolWithToolCallList)
                ? (message.toolWithToolCallList as Array<{ toolCall?: unknown }>).map(t => t.toolCall)
                : [];
        const calls: ToolCall[] = [];
        for (const c of list as Array<Record<string, unknown> | undefined>) {
            const fn = c?.function as Record<string, unknown> | undefined;
            if (typeof c?.id === 'string' && typeof fn?.name === 'string') {
                calls.push({ id: c.id, name: fn.name, args: parseArgs(fn.arguments) });
            }
        }
        const customer = (message.call as Record<string, unknown> | undefined)?.customer as Record<string, unknown> | undefined;
        return { format: 'vapi', calls, callerPhone: typeof customer?.number === 'string' ? customer.number : undefined };
    }
    if (typeof b.name === 'string') {
        const call = b.call as Record<string, unknown> | undefined;
        const phone = call?.direction === 'outbound' ? call?.to_number : call?.from_number;
        return {
            format: 'retell',
            calls: [{ name: b.name, args: parseArgs(b.args) }],
            callerPhone: typeof phone === 'string' ? phone : undefined,
        };
    }
    return null;
}
