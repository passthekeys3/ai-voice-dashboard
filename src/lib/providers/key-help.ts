import type { VoiceProvider } from '@/types';

export interface KeyHelp {
    label: string;
    signupUrl: string;
    /** Where the key lives once they have an account */
    keysUrl: string;
    placeholder: string;
    /** What a new account comes with, from the provider's own pricing page (checked Dec 2026) */
    free?: string;
    steps: string[];
}

/** How someone with no voice account gets a key. Checked against each provider's docs, Dec 2026. */
export const KEY_HELP: Record<VoiceProvider, KeyHelp> = {
    retell: {
        label: 'Retell',
        signupUrl: 'https://dashboard.retellai.com',
        keysUrl: 'https://dashboard.retellai.com',
        placeholder: 'key_...',
        free: 'New accounts get free credit to test with.',
        steps: [
            'Open Settings, then API Keys.',
            'Copy the key with the webhook badge. Calls won’t show up here with any other key.',
        ],
    },
    vapi: {
        label: 'Vapi',
        signupUrl: 'https://dashboard.vapi.ai/register',
        keysUrl: 'https://dashboard.vapi.ai/org/api-keys',
        placeholder: 'Private key',
        free: 'New accounts get free credit to test with.',
        steps: [
            'Open API Keys in the sidebar.',
            'Copy the private key, not the public one.',
        ],
    },
    bland: {
        label: 'Bland',
        signupUrl: 'https://app.bland.ai/signup',
        keysUrl: 'https://app.bland.ai/dashboard',
        placeholder: 'sk-...',
        steps: ['Copy your API key from the Bland dashboard.'],
    },
    elevenlabs: {
        label: 'ElevenLabs',
        signupUrl: 'https://elevenlabs.io/app/sign-up',
        keysUrl: 'https://elevenlabs.io/app/developers/api-keys',
        placeholder: 'sk_...',
        free: 'There is a free plan to test with.',
        steps: ['Open the API Keys tab.', 'Create a key and copy it.'],
    },
};
