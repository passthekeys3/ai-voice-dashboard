import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { retellVoiceModelFits, getRetellVoiceProvider, resolveRetellVoiceModel } from './retell';

let respond: (path: string) => { status: number; body: unknown };
let paths: string[];

beforeEach(() => {
    paths = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
        const path = new URL(String(input)).pathname;
        paths.push(path);
        const r = respond(path);
        return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
    }));
});
afterEach(() => vi.unstubAllGlobals());

describe('retellVoiceModelFits', () => {
    it('matches each voice provider with its own model family', () => {
        expect(retellVoiceModelFits('elevenlabs', 'eleven_v3')).toBe(true);
        expect(retellVoiceModelFits('elevenlabs', 'eleven_flash_v2_5')).toBe(true);
        expect(retellVoiceModelFits('cartesia', 'sonic-3')).toBe(true);
        expect(retellVoiceModelFits('openai', 'gpt-4o-mini-tts')).toBe(true);
        expect(retellVoiceModelFits('minimax', 'speech-02-turbo')).toBe(true);
        expect(retellVoiceModelFits('fish_audio', 's2.1-pro')).toBe(true);
        expect(retellVoiceModelFits('inworld', 'inworld-tts-2')).toBe(true);
    });

    it('rejects ElevenLabs models on other voices, and unknown providers', () => {
        expect(retellVoiceModelFits('cartesia', 'eleven_v3')).toBe(false);
        expect(retellVoiceModelFits('minimax', 'eleven_flash_v2_5')).toBe(false);
        expect(retellVoiceModelFits('platform', 'eleven_v3')).toBe(false);
        expect(retellVoiceModelFits(null, 'eleven_v3')).toBe(false);
    });
});

describe('getRetellVoiceProvider', () => {
    it('reads the provider from GET /get-voice', async () => {
        respond = () => ({ status: 200, body: { voice_id: 'v1', provider: 'cartesia' } });
        expect(await getRetellVoiceProvider('k', 'v1')).toBe('cartesia');
        expect(paths).toEqual(['/get-voice/v1']);
    });

    it('falls back to the voice ID prefix when the lookup fails', async () => {
        respond = () => ({ status: 404, body: { error: 'not found' } });
        expect(await getRetellVoiceProvider('k', '11labs-Adrian')).toBe('elevenlabs');
        expect(await getRetellVoiceProvider('k', 'custom_voice_1')).toBeNull();
    });
});

describe('resolveRetellVoiceModel', () => {
    it('keeps an ElevenLabs model for an ElevenLabs voice', async () => {
        respond = () => ({ status: 200, body: { provider: 'elevenlabs' } });
        expect(await resolveRetellVoiceModel('k', 'v1', 'eleven_v3')).toBe('eleven_v3');
    });

    it('drops an ElevenLabs model for a voice from another provider', async () => {
        respond = () => ({ status: 200, body: { provider: 'minimax' } });
        expect(await resolveRetellVoiceModel('k', 'v1', 'eleven_v3')).toBeNull();
    });

    it('sends nothing when no model was asked for', async () => {
        respond = () => ({ status: 200, body: { provider: 'elevenlabs' } });
        expect(await resolveRetellVoiceModel('k', 'v1', '')).toBeNull();
        expect(paths).toEqual([]);
    });
});
