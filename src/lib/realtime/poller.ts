/** How often to poll while realtime is pushing updates, and while it is not */
export const CONNECTED_POLL_MS = 10_000;
export const DISCONNECTED_POLL_MS = 2_000;

/** A hung request must not stop polling for good */
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Run `load` repeatedly, one request at a time. A refresh asked for while a
 * request is in flight runs after it, so frequent pushes can't keep cancelling it.
 */
export function createPoller({ load, isConnected, shouldPoll }: {
    load: (signal: AbortSignal) => Promise<void>;
    isConnected: () => boolean;
    /** Asked only for timed polls; refresh() always loads */
    shouldPoll: () => boolean;
}) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight: AbortController | null = null;
    let queued = false;
    let stopped = false;

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (shouldPoll()) void run();
            else schedule();
        }, isConnected() ? CONNECTED_POLL_MS : DISCONNECTED_POLL_MS);
    }

    async function run() {
        clearTimeout(timer);
        const controller = new AbortController();
        inFlight = controller;
        const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            await load(controller.signal);
        } catch (err) {
            console.error('Poll failed:', err instanceof Error ? err.message : 'Unknown error');
        } finally {
            clearTimeout(timeout);
            inFlight = null;
            if (!stopped) {
                if (queued) {
                    queued = false;
                    void run();
                } else {
                    schedule();
                }
            }
        }
    }

    return {
        refresh() {
            if (stopped) return;
            if (inFlight) queued = true;
            else void run();
        },
        /** Call when the connection state changes so the new interval applies at once */
        reschedule() {
            if (!stopped && !inFlight) schedule();
        },
        stop() {
            stopped = true;
            clearTimeout(timer);
            inFlight?.abort();
        },
    };
}
