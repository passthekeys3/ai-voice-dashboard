import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPoller } from './poller';

let finish: () => void;
let connected: boolean;
let active: boolean;
let signals: AbortSignal[];
const load = vi.fn((signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<void>((resolve) => {
        finish = resolve;
        signal.addEventListener('abort', () => resolve());
    });
});
const make = () => createPoller({ load, isConnected: () => connected, shouldPoll: () => active });
const done = async () => { finish(); await vi.advanceTimersByTimeAsync(0); };

beforeEach(() => {
    vi.useFakeTimers();
    load.mockClear();
    signals = [];
    connected = false;
    active = true;
});
afterEach(() => vi.useRealTimers());

describe('createPoller', () => {
    it.each([[false, 2000], [true, 10_000]])('with connected=%s polls every %i ms', async (isUp, ms) => {
        connected = isUp;
        make().refresh();
        await done();
        await vi.advanceTimersByTimeAsync(ms - 1);
        expect(load).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('switches to the shorter interval as soon as the connection drops', async () => {
        connected = true;
        const poller = make();
        poller.refresh();
        await done();
        connected = false;
        poller.reschedule();
        await vi.advanceTimersByTimeAsync(2000);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('never overlaps or cancels a request, and folds pushes into one follow-up', async () => {
        const poller = make();
        poller.refresh();
        poller.refresh();
        poller.refresh();
        await vi.advanceTimersByTimeAsync(5000);
        expect(load).toHaveBeenCalledTimes(1);
        expect(signals[0].aborted).toBe(false);
        await done();
        expect(load).toHaveBeenCalledTimes(2);
        await done();
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('skips timed polls when there is nothing to poll', async () => {
        active = false;
        make().refresh();
        await done();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('gives up on a hung request and carries on', async () => {
        make().refresh();
        await vi.advanceTimersByTimeAsync(32_000);
        expect(signals[0].aborted).toBe(true);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('aborts and stops for good', async () => {
        const poller = make();
        poller.refresh();
        poller.stop();
        poller.refresh();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(signals[0].aborted).toBe(true);
        expect(load).toHaveBeenCalledTimes(1);
    });
});
