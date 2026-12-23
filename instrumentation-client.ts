/**
 * Next.js Client Instrumentation: runs in the browser before the page becomes interactive.
 *
 * Sentry is loaded after that, so it doesn't hold up slow phones. Errors from before then are
 * kept and reported as soon as it is there.
 *
 * Note: sentry.client.config.ts is only auto-injected by webpack.
 * For Turbopack, this file is the correct entry point.
 */
type BrowserSentry = typeof import('@/lib/sentry-browser');

let sentry: BrowserSentry | undefined;

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    const early: unknown[] = [];
    let loading = false;

    const load = async () => {
        if (loading) return;
        loading = true;
        try {
            sentry = await import('@/lib/sentry-browser');
        } catch {
            return; // Blocked or offline: the page works without error reporting
        }
        // Sentry listens for itself from here
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
        early.forEach((error) => sentry?.captureException(error));
    };
    const keep = (error: unknown) => {
        if (early.length < 10) early.push(error);
        void load();
    };
    const onError = (event: ErrorEvent) => { if (event.error) keep(event.error); };
    const onRejection = (event: PromiseRejectionEvent) => keep(event.reason);

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    const loadWhenIdle = () => {
        // Safari has no requestIdleCallback
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => void load(), { timeout: 5000 });
        else setTimeout(() => void load(), 2000);
    };
    if (document.readyState === 'complete') loadWhenIdle();
    else window.addEventListener('load', loadWhenIdle, { once: true });
}

/** Lets Sentry follow navigation between pages. */
export const onRouterTransitionStart: BrowserSentry['captureRouterTransitionStart'] = (...args) =>
    sentry?.captureRouterTransitionStart(...args);
