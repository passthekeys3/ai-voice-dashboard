/**
 * Speech recognition an agency can pick for a Vapi agent. Vapi has no API that lists these, so this
 * follows docs.vapi.ai/providers/transcriber/overview and its API description (checked December 22,
 * 2026). An agent that uses something else keeps it: the editor shows it as the current choice.
 */

export const TRANSCRIBER_LANGUAGES: Record<string, string> = {
    en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese',
    nl: 'Dutch', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', multi: 'Several languages (automatic)',
};
const { multi: _multi, ...single } = TRANSCRIBER_LANGUAGES;
const EACH = Object.keys(single);
const EACH_OR_MIXED = [...EACH, 'multi'];

export interface VapiTranscriberOption {
    provider: string;
    model?: string;
    label: string;
    languages: string[];
}

export const VAPI_TRANSCRIBERS: VapiTranscriberOption[] = [
    { provider: 'deepgram', model: 'nova-3', label: 'Deepgram Nova 3', languages: EACH_OR_MIXED },
    { provider: 'deepgram', model: 'nova-2', label: 'Deepgram Nova 2', languages: EACH_OR_MIXED },
    { provider: 'deepgram', model: 'nova-2-phonecall', label: 'Deepgram Nova 2 Phone Call', languages: ['en'] },
    { provider: 'deepgram', model: 'flux-general-en', label: 'Deepgram Flux (English)', languages: ['en'] },
    { provider: 'deepgram', model: 'flux-general-multi', label: 'Deepgram Flux (multilingual)', languages: EACH.filter((l) => l !== 'ko' && l !== 'zh') },
    { provider: '11labs', model: 'scribe_v3_live', label: 'ElevenLabs Scribe v3 Live', languages: EACH_OR_MIXED },
    { provider: '11labs', model: 'scribe_v2_realtime', label: 'ElevenLabs Scribe v2 Realtime', languages: EACH },
    { provider: 'openai', model: 'gpt-4o-transcribe', label: 'OpenAI GPT-4o Transcribe', languages: EACH },
    { provider: 'openai', model: 'gpt-4o-mini-transcribe', label: 'OpenAI GPT-4o Mini Transcribe', languages: EACH },
    { provider: 'assembly-ai', label: 'AssemblyAI', languages: ['en', 'multi'] },
    { provider: 'cartesia', model: 'ink-whisper', label: 'Cartesia Ink Whisper', languages: EACH },
    { provider: 'soniox', model: 'stt-rt-v6', label: 'Soniox v6', languages: EACH },
    { provider: 'xai', model: 'default', label: 'xAI', languages: EACH.filter((l) => l !== 'nl' && l !== 'zh') },
];

/** One string per transcriber, for a select box */
export const transcriberKey = (t: { provider?: string; model?: string }) => (t.provider ? `${t.provider}:${t.model ?? ''}` : '');

export function fromTranscriberKey(key: string): { provider: string; model?: string } | undefined {
    const at = key.indexOf(':');
    if (at < 1) return undefined;
    const model = key.slice(at + 1);
    return { provider: key.slice(0, at), ...(model && { model }) };
}
