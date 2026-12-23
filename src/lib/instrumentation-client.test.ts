import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const captureException = vi.fn();
vi.mock('@/lib/sentry-browser', () => ({ captureException, captureRouterTransitionStart: vi.fn() }));

class FakeWindow extends EventTarget {
    idle: (() => void)[] = [];
    requestIdleCallback = (callback: () => void) => this.idle.push(callback);
}
const event = (type: string, fields: object) => Object.assign(new Event(type), fields);

describe('browser error reporting', () => {
    let page: FakeWindow;

    beforeEach(() => {
        vi.resetModules();
        captureException.mockClear();
        page = new FakeWindow();
        vi.stubGlobal('window', page);
        vi.stubGlobal('document', { readyState: 'loading' });
        vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://key@example.com/1');
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it('waits for the page to load and go idle', async () => {
        await import('../../instrumentation-client');
        expect(page.idle).toHaveLength(0);
        page.dispatchEvent(new Event('load'));
        expect(page.idle).toHaveLength(1);
    });

    it('reports errors from before it was loaded, once each', async () => {
        await import('../../instrumentation-client');
        const crash = new Error('early crash');
        const rejection = new Error('early rejection');
        page.dispatchEvent(event('error', { error: crash }));
        page.dispatchEvent(event('unhandledrejection', { reason: rejection }));

        await vi.waitFor(() => expect(captureException.mock.calls).toEqual([[crash], [rejection]]));

        // From here Sentry's own listeners report, so ours must be gone
        page.dispatchEvent(event('error', { error: new Error('later') }));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(captureException).toHaveBeenCalledTimes(2);
    });

    it('does nothing without a Sentry address', async () => {
        vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
        await import('../../instrumentation-client');
        page.dispatchEvent(event('error', { error: new Error('x') }));
        page.dispatchEvent(new Event('load'));
        expect(page.idle).toHaveLength(0);
        expect(captureException).not.toHaveBeenCalled();
    });
});
