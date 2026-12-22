/** The voices an agency can pick from, from every provider it has a key for. */

import type { Voice } from '@/lib/agent-builder/types';
import { listBlandVoices } from '@/lib/providers/bland';
import type { ResolvedApiKeys } from '@/lib/providers/resolve-keys';
import { ServiceError } from '@/lib/service-error';

const PROVIDER_API_TIMEOUT = 15_000;

/**
 * Curated ElevenLabs voices available on Vapi by default.
 * Vapi doesn't expose a list-voices API — it relies on third-party TTS providers.
 * These are ElevenLabs' most popular pre-made voices that work out of the box.
 * Voice IDs sourced from ElevenLabs' public voice library.
 */
const VAPI_ELEVENLABS_VOICES: Voice[] = [
    { id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'AZnzlk1XvdvUeBnXmlld', name: 'Domi', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'MF3mGyEYCl7XYWbV9V6O', name: 'Elli', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'XB0fDUnXU5powFXDhCwa', name: 'Charlotte', provider: 'vapi', gender: 'female', accent: 'British', age: 'middle-aged' },
    { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice', provider: 'vapi', gender: 'female', accent: 'British', age: 'middle-aged' },
    { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily', provider: 'vapi', gender: 'female', accent: 'British', age: 'middle-aged' },
    { id: 'jBpfuIE2acCO8z3wKNLl', name: 'Gigi', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'jsCqWAovK2LkecY7zXl4', name: 'Freya', provider: 'vapi', gender: 'female', accent: 'American', age: 'young' },
    { id: 'z9fAnlkpzviPz146aGWa', name: 'Glinda', provider: 'vapi', gender: 'female', accent: 'American', age: 'middle-aged' },
    { id: 'ErXwobaYiN019PkySvjV', name: 'Antoni', provider: 'vapi', gender: 'male', accent: 'American', age: 'young' },
    { id: 'VR6AewLTigWG4xSOukaG', name: 'Arnold', provider: 'vapi', gender: 'male', accent: 'American', age: 'middle-aged' },
    { id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', provider: 'vapi', gender: 'male', accent: 'American', age: 'middle-aged' },
    { id: 'yoZ06aMxZJJ28mfd3POQ', name: 'Sam', provider: 'vapi', gender: 'male', accent: 'American', age: 'young' },
    { id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh', provider: 'vapi', gender: 'male', accent: 'American', age: 'young' },
    { id: 'IKne3meq5aSn9XLyUdCD', name: 'Charlie', provider: 'vapi', gender: 'male', accent: 'Australian', age: 'middle-aged' },
    { id: 'TX3LPaxmHKxFdv7VOQHJ', name: 'Liam', provider: 'vapi', gender: 'male', accent: 'American', age: 'young' },
    { id: 'ZQe5CZNOzWyzPSCn5a3c', name: 'James', provider: 'vapi', gender: 'male', accent: 'Australian', age: 'mature' },
    { id: 'bIHbv24MWmeRgasZH58o', name: 'Will', provider: 'vapi', gender: 'male', accent: 'American', age: 'young' },
    { id: 'onwK4e9ZLuTAKqWW03F9', name: 'Daniel', provider: 'vapi', gender: 'male', accent: 'British', age: 'middle-aged' },
    { id: 'N2lVS1w4EoAxEBqZHePr', name: 'Callum', provider: 'vapi', gender: 'male', accent: 'British', age: 'middle-aged' },
    { id: 'ODq5zmih8GrVes37Dizd', name: 'Patrick', provider: 'vapi', gender: 'male', accent: 'American', age: 'middle-aged' },
];

export async function listVoices(keys: ResolvedApiKeys, provider?: string | null): Promise<Voice[]> {
    const {
        retell_api_key: retellKey,
        vapi_api_key: vapiKey,
        bland_api_key: blandKey,
        elevenlabs_api_key: elevenlabsKey,
    } = keys;

    const allVoices: Voice[] = [];

    // Fetch Retell voices
    if (retellKey && (!provider || provider === 'retell')) {
        try {
            const retellResponse = await fetch('https://api.retellai.com/list-voices', {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${retellKey}`,
                },
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (retellResponse.ok) {
                const voices = await retellResponse.json();
                for (const voice of voices) {
                    allVoices.push({
                        id: voice.voice_id,
                        name: voice.voice_name,
                        provider: voice.provider || 'retell',
                        gender: voice.gender,
                        accent: voice.accent,
                        age: voice.age,
                        preview_url: voice.preview_audio_url,
                    });
                }
            }
        } catch (err) {
            console.error('Error fetching Retell voices:', err instanceof Error ? err.message : 'Unknown error');
        }
    }

    // Fetch Bland voices
    if (blandKey && (!provider || provider === 'bland')) {
        try {
            const blandVoices = await listBlandVoices(blandKey);
            for (const voice of blandVoices) {
                allVoices.push({
                    id: voice.voice_id,
                    name: voice.name,
                    provider: 'bland',
                    preview_url: voice.preview_url,
                });
            }
        } catch (err) {
            console.error('Error fetching Bland voices:', err instanceof Error ? err.message : 'Unknown error');
            // Fallback: provide curated Bland default voices when API fails
            allVoices.push(
                { id: 'matt', name: 'Matt', provider: 'bland' },
                { id: 'mason', name: 'Mason', provider: 'bland' },
                { id: 'ryan', name: 'Ryan', provider: 'bland' },
                { id: 'adriana', name: 'Adriana', provider: 'bland' },
                { id: 'tina', name: 'Tina', provider: 'bland' },
                { id: 'evelyn', name: 'Evelyn', provider: 'bland' },
            );
        }
    }

    // Fetch ElevenLabs voices
    if (elevenlabsKey && (!provider || provider === 'elevenlabs')) {
        try {
            const elevenlabsResponse = await fetch('https://api.elevenlabs.io/v1/voices', {
                method: 'GET',
                headers: {
                    'xi-api-key': elevenlabsKey,
                },
                signal: AbortSignal.timeout(PROVIDER_API_TIMEOUT),
            });

            if (elevenlabsResponse.ok) {
                const data = await elevenlabsResponse.json();
                const voices = data.voices || [];
                for (const voice of voices) {
                    allVoices.push({
                        id: voice.voice_id,
                        name: voice.name,
                        provider: 'elevenlabs',
                        gender: voice.labels?.gender,
                        accent: voice.labels?.accent,
                        preview_url: voice.preview_url,
                    });
                }
            }
        } catch (err) {
            console.error('Error fetching ElevenLabs voices:', err instanceof Error ? err.message : 'Unknown error');
        }
    }

    // Vapi voices: Vapi uses third-party TTS providers (ElevenLabs, PlayHT, etc.)
    // and has no list-voices endpoint. We provide curated ElevenLabs defaults
    // that work out of the box with any Vapi account.
    if (vapiKey && (!provider || provider === 'vapi')) {
        for (const voice of VAPI_ELEVENLABS_VOICES) {
            allVoices.push(voice);
        }
    }

    if (allVoices.length === 0 && !retellKey && !vapiKey && !blandKey && !elevenlabsKey) {
        throw new ServiceError(400, 'No voice provider API key configured');
    }

    return allVoices;
}
