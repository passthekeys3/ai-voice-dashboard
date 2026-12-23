/** The voices an agency can pick from, from every provider it has a key for. */

import type { Voice } from '@/lib/agent-builder/types';
import { VAPI_VOICE_OPTIONS } from '@/lib/constants/vapi-voices';
import { listBlandVoices } from '@/lib/providers/bland';
import type { ResolvedApiKeys } from '@/lib/providers/resolve-keys';
import { ServiceError } from '@/lib/service-error';
import { PROVIDER_API_TIMEOUT } from '@/lib/constants/config';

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
        allVoices.push(...VAPI_VOICE_OPTIONS);
    }

    if (allVoices.length === 0 && !retellKey && !vapiKey && !blandKey && !elevenlabsKey) {
        throw new ServiceError(400, 'No voice provider API key configured');
    }

    return allVoices;
}
