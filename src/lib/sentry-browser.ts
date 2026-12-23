/**
 * Error reporting in the browser. Importing this sets it up, so load it with `import()`:
 * it is about 100 KB, and instrumentation-client.ts fetches it once the page is ready.
 */
import { init } from '@sentry/nextjs';
import { SENTRY_DATA_COLLECTION } from '../../sentry.privacy';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
    init({
        dsn,
        dataCollection: SENTRY_DATA_COLLECTION,
        tracesSampleRate: 0.1,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
    });
}

// Named, not the whole namespace, so the parts we don't use are left out of the download
export { captureException, captureRouterTransitionStart } from '@sentry/nextjs';
