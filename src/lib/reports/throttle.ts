/** Pause helper kept in its own module so tests can stub it. */
export const SEND_SPACING_MS = 600;

export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
