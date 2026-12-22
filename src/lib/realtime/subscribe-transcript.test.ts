import { describe, it, expect, vi, beforeEach } from 'vitest';

let listener: (msg: unknown) => void;
const channel = {
    on: vi.fn((_type: string, _filter: unknown, cb: (msg: unknown) => void) => {
        listener = cb;
        return channel;
    }),
    subscribe: vi.fn(() => channel),
};
const openChannel = vi.fn((_name: string) => channel);
const removeChannel = vi.fn(async (_channel: unknown) => 'ok');

vi.mock('@/lib/supabase/client', () => ({
    createClient: () => ({ channel: openChannel, removeChannel }),
}));

const { subscribeToCallTranscript } = await import('./subscribe-transcript');

const broadcast = (transcript: unknown) => ({
    type: 'broadcast',
    event: 'call:transcript',
    payload: { type: 'call:transcript', timestamp: 'now', payload: { call_id: 'call_1', transcript } },
});

describe('subscribeToCallTranscript', () => {
    beforeEach(() => vi.clearAllMocks());

    it('subscribes to the call channel and maps a broadcast to messages', () => {
        const onTranscript = vi.fn();
        subscribeToCallTranscript('call:call_1:abc', onTranscript);

        expect(openChannel).toHaveBeenCalledWith('call:call_1:abc');
        expect(channel.on).toHaveBeenCalledWith('broadcast', { event: 'call:transcript' }, expect.any(Function));
        expect(channel.subscribe).toHaveBeenCalledOnce();

        listener(broadcast('Agent: Hello\nUser: Hi there'));
        expect(onTranscript).toHaveBeenCalledWith([
            { role: 'agent', content: 'Hello' },
            { role: 'user', content: 'Hi there' },
        ]);
    });

    it('opens no channel when the server supplied none', () => {
        expect(() => subscribeToCallTranscript(undefined, vi.fn())()).not.toThrow();
        expect(openChannel).not.toHaveBeenCalled();
    });

    it.each([
        ['no message', undefined],
        ['no payload', {}],
        ['a null payload', { payload: null }],
        ['no inner payload', { payload: { type: 'call:transcript' } }],
        ['a non-string transcript', broadcast(42)],
        ['an empty transcript', broadcast('')],
        ['text with no speaker', broadcast('hello')],
    ])('ignores %s', (_label, msg) => {
        const onTranscript = vi.fn();
        subscribeToCallTranscript('call:call_1:abc', onTranscript);

        expect(() => listener(msg)).not.toThrow();
        expect(onTranscript).not.toHaveBeenCalled();
    });

    it('removes the channel on cleanup and delivers nothing afterwards', () => {
        const onTranscript = vi.fn();
        const cleanup = subscribeToCallTranscript('call:call_1:abc', onTranscript);

        cleanup();
        cleanup();
        listener(broadcast('Agent: late'));

        expect(removeChannel).toHaveBeenCalledOnce();
        expect(removeChannel).toHaveBeenCalledWith(channel);
        expect(onTranscript).not.toHaveBeenCalled();
    });
});
