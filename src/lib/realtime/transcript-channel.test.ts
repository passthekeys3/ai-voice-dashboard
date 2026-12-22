import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

const channel = { httpSend: vi.fn(async () => {}) };
const openChannel = vi.fn(() => channel);
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({ channel: openChannel, removeChannel: async () => {} }),
}));

const { transcriptChannelName } = await import('./transcript-channel');
const { broadcastTranscriptUpdate } = await import('./broadcast');

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe('transcript channel name', () => {
    it('signs the call id with the server secret', () => {
        vi.stubEnv('ENCRYPTION_KEY', 'secret-a');
        const name = transcriptChannelName('call_1')!;
        expect(name).toMatch(/^call:call_1:[0-9a-f]{64}$/);
        expect(transcriptChannelName('call_1')).toBe(name);
        expect(transcriptChannelName('call_2')!.split(':')[2]).not.toBe(name.split(':')[2]);
        vi.stubEnv('ENCRYPTION_KEY', 'secret-b');
        expect(transcriptChannelName('call_1')).not.toBe(name);
    });

    it('broadcasts on the signed channel', async () => {
        vi.stubEnv('ENCRYPTION_KEY', 'secret-a');
        await broadcastTranscriptUpdate({ callId: 'call_1', transcript: 'Agent: Hi' });
        expect(openChannel).toHaveBeenCalledWith(transcriptChannelName('call_1'));
        expect(channel.httpSend).toHaveBeenCalledOnce();
    });

    it('sends nothing and logs once without the secret', async () => {
        vi.stubEnv('ENCRYPTION_KEY', '');
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(transcriptChannelName('call_1')).toBeNull();
        await broadcastTranscriptUpdate({ callId: 'call_1', transcript: 'Agent: Hi' });
        expect(openChannel).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledOnce();
    });

    it('is marked server-only and imported by no client file', () => {
        const src = path.resolve(import.meta.dirname, '../..');
        const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
        const offenders = files.filter((f) => {
            const text = readFileSync(path.join(src, f), 'utf8');
            return /^['"]use client['"]/m.test(text) && /transcript-channel|realtime\/broadcast/.test(text);
        });
        expect(offenders).toEqual([]);
        expect(readFileSync(path.join(import.meta.dirname, 'transcript-channel.ts'), 'utf8')).toContain("import 'server-only';");
    });
});
