/**
 * Error reporting in the browser. Importing this sets it up, so load it with `import()`:
 * it is about 100 KB, and instrumentation-client.ts fetches it once the page is ready.
 */
import * as Sentry from '@sentry/nextjs';
import { SENTRY_DATA_COLLECTION } from '../../sentry.privacy';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
    Sentry.init({
        dsn,
        dataCollection: SENTRY_DATA_COLLECTION,
        tracesSampleRate: 0.1,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
    });
}

export const { captureException, captureRouterTransitionStart } = Sentry;
