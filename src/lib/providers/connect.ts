/** Browser-side: save a voice provider key for an agency that has none yet, and prove it works. */

import { PROVIDER_KEY_MAP } from '@/lib/constants/config';
import { KEY_HELP } from '@/lib/providers/key-help';
import type { VoiceProvider } from '@/types';

async function saveKey(provider: VoiceProvider, apiKey: string): Promise<Response> {
    return fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [PROVIDER_KEY_MAP[provider]]: apiKey }),
    });
}

/**
 * Only call this when the agency has no key for the provider: a key that fails the check is
 * removed again, so a typo never leaves the account looking connected.
 */
export async function connectProvider(provider: VoiceProvider, apiKey: string): Promise<void> {
    const saved = await saveKey(provider, apiKey.trim());
    if (!saved.ok) {
        const data = await saved.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save that key. Please try again.');
    }

    // Listing the account's agents is the check, and imports any they already have
    let failed: string[] | undefined;
    try {
        const response = await fetch('/api/sync', { method: 'POST' });
        if (response.ok) failed = (await response.json()).results?.agents?.failedProviders;
    } catch { /* unknown, handled below */ }

    // No answer says nothing about the key, so leave it in place
    if (!failed) throw new Error('We saved your key but could not check it. Please try again.');

    if (failed.includes(provider)) {
        await saveKey(provider, '').catch(() => {});
        throw new Error(`${KEY_HELP[provider].label} didn't accept that key. Check that you copied all of it and try again.`);
    }
}
