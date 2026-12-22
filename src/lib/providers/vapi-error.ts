/** Vapi's web SDK reports errors as nested objects, which would otherwise show as "[object Object]". */
export function vapiErrorMessage(error: unknown): string {
    let current: unknown = error;
    for (let depth = 0; depth < 6 && current; depth++) {
        if (typeof current === 'string') return current;
        if (typeof current !== 'object') break;
        const { errorMsg, message, error: inner } = current as Record<string, unknown>;
        if (typeof errorMsg === 'string' && errorMsg) return errorMsg;
        if (typeof message === 'string' && message) return message;
        if (Array.isArray(message)) return message.join('. ');
        current = inner ?? message;
    }
    return 'The call failed to start. Please try again.';
}
