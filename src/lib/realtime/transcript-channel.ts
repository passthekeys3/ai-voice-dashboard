/**
 * Name of the realtime channel a call's live transcript is sent on. Server only.
 *
 * Broadcast channels are public, so the name itself is the secret: without the
 * signature, knowing a call id is not enough to listen in.
 */
import 'server-only';
import { createHmac } from 'crypto';

const PURPOSE = 'transcript-channel:v1';

let warned = false;

/** Returns null (no live transcript) when the server secret is missing. */
export function transcriptChannelName(callId: string): string | null {
    const secret = process.env.ENCRYPTION_KEY;
    if (!secret) {
        if (!warned) console.error('ENCRYPTION_KEY is not set: live transcripts are turned off');
        warned = true;
        return null;
    }
    // A key of its own, so the encryption secret is not reused as is
    const key = createHmac('sha256', secret).update(PURPOSE).digest();
    const signature = createHmac('sha256', key).update(callId).digest('hex');
    return `call:${callId}:${signature}`;
}
