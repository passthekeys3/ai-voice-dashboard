/**
 * Browser-side subscription to the live transcript the server broadcasts
 * (see broadcastTranscriptUpdate in ./broadcast). Safe to import in client code.
 */

import { createClient } from '@/lib/supabase/client';
import { parseTranscript } from '@/lib/utils/transcript';

export interface TranscriptMessage {
    role: 'agent' | 'user';
    content: string;
}

/**
 * Listen for a call's transcript on the channel the server handed out (none means
 * no live push). Each broadcast carries the full transcript so far, so the
 * callback replaces what it had. Returns a cleanup function; nothing
 * is delivered once it has been called.
 */
export function subscribeToCallTranscript(
    channelName: string | undefined,
    onTranscript: (messages: TranscriptMessage[]) => void,
): () => void {
    if (!channelName) return () => {};
    let active = true;

    try {
        const supabase = createClient();
        const channel = supabase
            .channel(channelName)
            .on('broadcast', { event: 'call:transcript' }, (msg: { payload?: unknown }) => {
                if (!active) return;
                // msg.payload is the body the server sent: { type, timestamp, payload: { call_id, transcript } }
                const body = msg?.payload as { payload?: { transcript?: unknown } } | null | undefined;
                const transcript = body?.payload?.transcript;
                if (typeof transcript !== 'string') return;

                const messages = parseTranscript(transcript).map(line => ({ role: line.speaker, content: line.text }));
                if (messages.length > 0) onTranscript(messages);
            })
            .subscribe();

        return () => {
            if (!active) return;
            active = false;
            void supabase.removeChannel(channel);
        };
    } catch (err) {
        // A missing live transcript must never stop the call itself
        console.error('Live transcript unavailable:', err instanceof Error ? err.message : 'Unknown error');
        return () => {};
    }
}
