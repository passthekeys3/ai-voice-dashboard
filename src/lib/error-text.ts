/** The message in an API error response, which is either `{ error: "text" }` or `{ error: { message: "text" } }`. */
export function errorText(data: unknown, fallback: string): string {
    const error = (data as { error?: unknown } | null | undefined)?.error;
    const text = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : error;
    return typeof text === 'string' && text ? text : fallback;
}
