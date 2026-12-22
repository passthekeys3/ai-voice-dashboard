/**
 * Vapi's own active voices. Vapi has no API that lists them, so this copies the "Active voices"
 * table at docs.vapi.ai/providers/voice/vapi-voices (checked December 22, 2026). Its API still
 * accepts some retired names, so go by that table. The first voice is used when nothing else decides.
 *
 * v2: works with Vapi's newer voice version, which sounds better and costs less.
 */
const VAPI_VOICES = [
    { id: 'Clara', gender: 'female', accent: 'American', age: 'adult', v2: true },
    { id: 'Elliot', gender: 'male', accent: 'Canadian', age: 'young', v2: true },
    { id: 'Emma', gender: 'female', accent: 'American', age: 'young', v2: true },
    { id: 'Godfrey', gender: 'male', accent: 'American', age: 'young', v2: true },
    { id: 'Kai', gender: 'male', accent: 'American', age: 'adult', v2: true },
    { id: 'Layla', gender: 'female', accent: 'American', age: 'young', v2: true },
    { id: 'Naina', gender: 'female', accent: 'Indian American', age: 'young', v2: true },
    { id: 'Neil', gender: 'male', accent: 'American', age: 'young', v2: true },
    { id: 'Nico', gender: 'male', accent: 'American', age: 'young', v2: true },
    { id: 'Sagar', gender: 'male', accent: 'Indian American', age: 'young', v2: true },
    { id: 'Savannah', gender: 'female', accent: 'American', age: 'young', v2: true },
    { id: 'Sid', gender: 'male', accent: 'American', age: 'young', v2: true },
    { id: 'Dan', gender: 'male', accent: 'British', v2: false },
    { id: 'Gustavo', gender: 'male', accent: 'Latin American', age: '20s', v2: false },
    { id: 'Jess', gender: 'female', accent: 'American', age: 'youthful', v2: false },
    { id: 'Leah', gender: 'female', accent: 'American', v2: false },
    { id: 'Leo', gender: 'male', accent: 'American', v2: false },
    { id: 'Mia', gender: 'female', accent: 'American', v2: false },
    { id: 'Rohan', gender: 'male', accent: 'Indian American', age: '20s', v2: false },
    { id: 'Tara', gender: 'female', accent: 'American', v2: false },
    { id: 'Zac', gender: 'male', accent: 'American', v2: false },
    { id: 'Zoe', gender: 'female', accent: 'American', v2: false },
] as const;

/** For voice pickers */
export const VAPI_VOICE_OPTIONS = VAPI_VOICES.map(({ v2: _v2, ...voice }) => ({ ...voice, name: voice.id, provider: 'vapi' }));

/** The voice setting Vapi expects for a voice picked in the app. Any other ID is an ElevenLabs one. */
export function vapiVoice(voiceId: string): { provider: string; voiceId: string; version?: number } {
    const own = VAPI_VOICES.find((v) => v.id === voiceId);
    if (!own) return { provider: '11labs', voiceId };
    return { provider: 'vapi', voiceId, ...(own.v2 && { version: 2 }) };
}
