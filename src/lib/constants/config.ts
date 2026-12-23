/**
 * Application configuration constants
 *
 * Shared values used across multiple files. Only add values here
 * if they are duplicated in 2+ files with the same meaning.
 * File-local constants (used in one place) should stay local.
 */

import type { BillingType, VoiceProvider, Agency } from '@/types';

// ── Voice Providers ─────────────────────────────────────
// Single source of truth for all provider-related constants.
// Adding a new provider? Update these 4 values and everything flows.

/** All supported voice providers (order = auto-select priority) */
export const VOICE_PROVIDERS: VoiceProvider[] = ['retell', 'vapi', 'bland', 'elevenlabs'];

/** Providers a new account can connect. Bland still works for anyone who already has a key saved. */
export const CONNECTABLE_PROVIDERS = VOICE_PROVIDERS.filter(p => p !== 'bland');

/** Human-readable provider labels for UI display */
export const PROVIDER_LABELS: Record<string, string> = {
    retell: 'Retell AI',
    vapi: 'Vapi',
    bland: 'Bland.ai',
    elevenlabs: 'ElevenLabs',
};

/** Agency/client DB column names for provider API keys */
export const PROVIDER_KEY_FIELDS = [
    'retell_api_key',
    'vapi_api_key',
    'bland_api_key',
    'elevenlabs_api_key',
] as const;

/** Comma-separated key fields for Supabase .select() queries */
export const PROVIDER_KEY_SELECT = PROVIDER_KEY_FIELDS.join(', ');

/** Type for the result of a Supabase `.select(PROVIDER_KEY_SELECT)` query */
export type ProviderKeyRow = {
    retell_api_key: string | null;
    vapi_api_key: string | null;
    bland_api_key: string | null;
    elevenlabs_api_key: string | null;
};

/** Map provider name → DB column name */
export const PROVIDER_KEY_MAP: Record<VoiceProvider, typeof PROVIDER_KEY_FIELDS[number]> = {
    retell: 'retell_api_key',
    vapi: 'vapi_api_key',
    bland: 'bland_api_key',
    elevenlabs: 'elevenlabs_api_key',
};

/**
 * Determine which voice providers an agency has configured (has API key set).
 * Returns providers in priority order (Retell → Vapi → Bland → ElevenLabs).
 */
export function getAvailableProviders(agency: Pick<Agency, 'retell_api_key' | 'vapi_api_key' | 'bland_api_key' | 'elevenlabs_api_key'>): VoiceProvider[] {
    return VOICE_PROVIDERS.filter(p => !!agency[PROVIDER_KEY_MAP[p]]);
}

// ── Billing ──────────────────────────────────────────────
/** Valid billing types for clients */
export const VALID_BILLING_TYPES: BillingType[] = ['subscription', 'per_minute', 'one_time'];

// ── Content Limits ───────────────────────────────────────
/** Max system prompt / prompt override length (characters) */
export const MAX_PROMPT_LENGTH = 50_000;

/** Max transcript length stored in DB per call (characters) */
export const MAX_TRANSCRIPT_LENGTH = 500_000;

// ── UI Feedback Timers ───────────────────────────────────
/** How long to show "Copied!" feedback before clearing (ms) */
export const COPY_FEEDBACK_TIMEOUT = 2_000;

/** How long to show success/saved notifications before clearing (ms) */
export const SUCCESS_NOTIFICATION_TIMEOUT = 3_000;

// ── OAuth Defaults ───────────────────────────────────────
/** Default token expiry when provider doesn't specify (seconds) — 2 hours */
export const DEFAULT_TOKEN_EXPIRY_SECONDS = 7_200;

// ── Voice & LLM Model Options ───────────────────────────
// Tell 1 ('tell-1', Retell's own LLM) became the Retell default on 2026-12-21.
// Model IDs are checked against each provider's API schema; prices last
// verified 2026-10-12. Providers retire models — re-check these lists periodically,
// since an ID missing from a provider's enum fails agent creation.
//
// `retires` is the day a model stops being offered: when its maker shuts it down, or when
// the voice provider moves agents off it, whichever is first (checked 2026-12-22). Keep the
// entry afterwards so older agents still show a name and price. Sources:
// docs.retellai.com/deprecation-notice/models, developers.openai.com/api/docs/deprecations,
// aistudio.google.com/docs/deprecations, elevenlabs.io/docs/eleven-agents/customization/llm

/**
 * Model defaults per provider. Existing agents keep whatever they were created
 * with; these only apply to new agents and to missing config values.
 */
export const DEFAULT_MODELS = {
    retell: { llm: 'tell-1', voice: 'eleven_v3' },
    vapi: { llm: 'gpt-6-luna' },
    elevenlabs: { llm: 'gemini-3.5-flash', voice: 'eleven_flash_v2' },
} as const;

/** Default LLM and voice model for a provider ('' where the provider doesn't take one) */
export function defaultModelsFor(provider: VoiceProvider): { llmModel: string; voiceModel: string } {
    switch (provider) {
        case 'retell': return { llmModel: DEFAULT_MODELS.retell.llm, voiceModel: DEFAULT_MODELS.retell.voice };
        case 'vapi': return { llmModel: DEFAULT_MODELS.vapi.llm, voiceModel: '' };
        case 'elevenlabs': return { llmModel: DEFAULT_MODELS.elevenlabs.llm, voiceModel: DEFAULT_MODELS.elevenlabs.voice };
        case 'bland': return { llmModel: '', voiceModel: '' };
    }
}

/**
 * Flat per-minute platform fee charged on every call, before voice and LLM.
 * Retell: "Retell Voice Infra". ElevenLabs Agents: per-minute call charge
 * (voice model choice doesn't change it).
 */
export const PLATFORM_COST_PER_MIN = {
    // retellai.com/pricing, checked Dec 21, 2026
    retell: 0.055,
    elevenlabs: 0.08,
} as const;

/**
 * Retell's per-minute price for every voice that isn't ElevenLabs (Retell platform,
 * Cartesia, OpenAI, MiniMax, Fish Audio, Inworld). From retellai.com/pricing, Dec 21, 2026.
 */
export const RETELL_STANDARD_VOICE_COST_PER_MIN = 0.015;

/** Voice providers Retell reports for a voice (GET /list-voices `provider`) */
export type RetellVoiceProvider =
    | 'elevenlabs' | 'openai' | 'cartesia' | 'minimax' | 'fish_audio' | 'inworld' | 'platform' | 'xai';

/**
 * Voice models Retell accepts in `voice_model`, grouped by the voice provider they work with.
 * Values from Retell's create-agent API reference; prices from retellai.com/pricing
 * (both checked Dec 21, 2026). Newest first within each provider.
 */
export const RETELL_VOICE_MODELS = [
    { value: 'eleven_v4_turbo', label: 'ElevenLabs v4 Turbo', description: 'Newest, fast', costPerMin: 0.08, voiceProvider: 'elevenlabs' },
    { value: 'eleven_v4', label: 'ElevenLabs v4', description: 'Newest, highest quality', costPerMin: 0.10, voiceProvider: 'elevenlabs' },
    { value: 'eleven_v3_conversational', label: 'ElevenLabs v3 Conversational', description: 'Tuned for dialogue', costPerMin: 0.08, voiceProvider: 'elevenlabs' },
    { value: 'eleven_v3', label: 'ElevenLabs v3', description: 'Expressive', costPerMin: 0.10, voiceProvider: 'elevenlabs' },
    { value: 'eleven_multilingual_v2', label: 'Multilingual v2', description: 'Standard multilingual', costPerMin: 0.06, voiceProvider: 'elevenlabs' },
    { value: 'eleven_flash_v2_5', label: 'Flash v2.5', description: 'Fast, multilingual', costPerMin: 0.04, voiceProvider: 'elevenlabs' },
    { value: 'eleven_flash_v2', label: 'Flash v2', description: 'Fast, English only', costPerMin: 0.04, voiceProvider: 'elevenlabs' },
    { value: 'sonic-3.6', label: 'Cartesia Sonic 3.6', description: 'Newest Cartesia', costPerMin: 0.015, voiceProvider: 'cartesia' },
    { value: 'sonic-3.5', label: 'Cartesia Sonic 3.5', description: 'Cartesia', costPerMin: 0.015, voiceProvider: 'cartesia' },
    { value: 'sonic-3-latest', label: 'Cartesia Sonic 3 (latest)', description: 'Cartesia, auto-updates', costPerMin: 0.015, voiceProvider: 'cartesia' },
    { value: 'sonic-3', label: 'Cartesia Sonic 3', description: 'Cartesia', costPerMin: 0.015, voiceProvider: 'cartesia' },
    { value: 'gpt-4o-mini-tts', label: 'OpenAI GPT-4o Mini TTS', description: 'OpenAI', costPerMin: 0.015, voiceProvider: 'openai' },
    { value: 'tts-1', label: 'OpenAI TTS-1', description: 'OpenAI', costPerMin: 0.015, voiceProvider: 'openai' },
    { value: 'speech-2.8-turbo', label: 'MiniMax Speech 2.8 Turbo', description: 'Newest MiniMax', costPerMin: 0.015, voiceProvider: 'minimax' },
    { value: 'speech-02-turbo', label: 'MiniMax Speech 02 Turbo', description: 'MiniMax', costPerMin: 0.015, voiceProvider: 'minimax' },
    { value: 's3-pro', label: 'Fish Audio S3 Pro', description: 'Newest Fish Audio', costPerMin: 0.015, voiceProvider: 'fish_audio' },
    { value: 's2.1-pro', label: 'Fish Audio S2.1 Pro', description: 'Fish Audio', costPerMin: 0.015, voiceProvider: 'fish_audio' },
    { value: 's2-pro', label: 'Fish Audio S2 Pro', description: 'Fish Audio', costPerMin: 0.015, voiceProvider: 'fish_audio' },
    { value: 'inworld-tts-2', label: 'Inworld TTS 2', description: 'Inworld', costPerMin: 0.015, voiceProvider: 'inworld' },
    { value: 'inworld-tts-2-flash', label: 'Inworld TTS 2 Flash', description: 'Fast Inworld', costPerMin: 0.015, voiceProvider: 'inworld' },
] as const;

const RETELL_VOICE_ID_PREFIX_PROVIDERS: ReadonlyArray<readonly [string, RetellVoiceProvider]> = [
    ['11labs-', 'elevenlabs'],
    ['openai-', 'openai'],
    ['cartesia-', 'cartesia'],
    ['minimax-', 'minimax'],
    ['fish_audio-', 'fish_audio'],
    ['inworld-', 'inworld'],
    ['xai-', 'xai'],
    ['retell-', 'platform'],
    ['platform-', 'platform'],
];

/** A Retell voice's provider, read from its voice ID prefix (e.g. "cartesia-Cleo"), or null if unknown */
export function retellVoiceProviderFromId(voiceId: string | null | undefined): RetellVoiceProvider | null {
    if (!voiceId) return null;
    const match = RETELL_VOICE_ID_PREFIX_PROVIDERS.find(([prefix]) => voiceId.startsWith(prefix));
    return match ? match[1] : null;
}

/**
 * Retell voice models that work with a voice. Unknown voices get the ElevenLabs list
 * (the server drops a model that doesn't fit). Retell platform and xAI voices take none.
 */
function retellVoiceModelsForVoice(voiceId: string | null | undefined): readonly ModelOption[] {
    const voiceProvider = retellVoiceProviderFromId(voiceId) ?? 'elevenlabs';
    return RETELL_VOICE_MODELS.filter(m => m.voiceProvider === voiceProvider);
}

/**
 * LLMs available on Retell: values from Retell's create-retell-llm API reference,
 * prices from https://www.retellai.com/pricing (standard tier), both checked Dec 21, 2026.
 * `s2s: true` models are speech-to-speech: Retell takes them in `s2s_model`,
 * not `model`, and they replace the separate voice model.
 */
export const RETELL_LLM_MODELS = [
    { value: 'tell-1', label: 'Tell 1', description: "Default, Retell's fastest model", costPerMin: 0.035 },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'Retell recommended', costPerMin: 0.064 },
    { value: 'claude-5-sonnet', label: 'Claude 5 Sonnet', description: 'Retell recommended', costPerMin: 0.064 },
    { value: 'gpt-5.5', label: 'GPT-5.5', description: 'Most capable GPT-5', costPerMin: 0.16 },
    { value: 'gpt-5.4', label: 'GPT-5.4', description: 'Strong, balanced', costPerMin: 0.08 },
    { value: 'gpt-6-astra', label: 'GPT-6 Astra', description: 'Most capable', costPerMin: 0.32 },
    { value: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', description: 'Fast GPT-6', costPerMin: 0.064 },
    { value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Balanced GPT-6', costPerMin: 0.032 },
    { value: 'gpt-6-sol', label: 'GPT-6 Sol', description: 'Fast GPT-6', costPerMin: 0.064 },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Low cost', costPerMin: 0.0032 },
    { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', description: 'Low cost', costPerMin: 0.0064 },
    { value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', description: 'Fast GPT-5.4', costPerMin: 0.024 },
    { value: 'gpt-5.4-nano', label: 'GPT-5.4 Nano', description: 'Cheapest GPT-5.4', costPerMin: 0.0064, retires: '2027-03-31' },
    { value: 'gpt-5.2', label: 'GPT-5.2', description: 'Strong reasoning', costPerMin: 0.056 },
    { value: 'gpt-5.1', label: 'GPT-5.1', description: 'Capable', costPerMin: 0.04, retires: '2027-03-31' },
    { value: 'gpt-5', label: 'GPT-5', description: 'Capable', costPerMin: 0.04, retires: '2026-12-11' },
    { value: 'gpt-5-mini', label: 'GPT-5 Mini', description: 'Fast GPT-5', costPerMin: 0.008, retires: '2026-12-11' },
    { value: 'gpt-5-nano', label: 'GPT-5 Nano', description: 'Cheapest GPT-5', costPerMin: 0.0016, retires: '2026-12-11' },
    { value: 'gpt-4.1', label: 'GPT-4.1', description: 'Older GPT', costPerMin: 0.045, retires: '2027-01-14' },
    { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', description: 'Older GPT', costPerMin: 0.0128, retires: '2027-01-14' },
    { value: 'claude-5.5-opus', label: 'Claude 5.5 Opus', description: 'Most capable Claude', costPerMin: 0.128 },
    { value: 'claude-5.5-sonnet', label: 'Claude 5.5 Sonnet', description: 'Latest Sonnet', costPerMin: 0.064 },
    { value: 'claude-5.5-haiku', label: 'Claude 5.5 Haiku', description: 'Fast, low cost', costPerMin: 0.0032 },
    { value: 'claude-5-opus', label: 'Claude 5 Opus', description: 'Capable Claude', costPerMin: 0.16 },
    { value: 'claude-4.6-sonnet', label: 'Claude 4.6 Sonnet', description: 'Previous Sonnet', costPerMin: 0.08 },
    { value: 'claude-4.5-sonnet', label: 'Claude 4.5 Sonnet', description: 'Previous Sonnet', costPerMin: 0.08, retires: '2026-11-30' },
    { value: 'claude-4.5-haiku', label: 'Claude 4.5 Haiku', description: 'Previous Haiku', costPerMin: 0.025 },
    { value: 'gemini-4-argon', label: 'Gemini 4 Argon', description: 'Newest Gemini', costPerMin: 0.128 },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Latest Gemini', costPerMin: 0.048 },
    { value: 'gemini-3.7-flash', label: 'Gemini 3.7 Flash', description: 'Fast Gemini', costPerMin: 0.048 },
    { value: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', description: 'Fast Gemini', costPerMin: 0.024 },
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', description: 'Fast Gemini', costPerMin: 0.048 },
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', description: 'Low cost Gemini', costPerMin: 0.0096 },
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', description: 'Cheapest Gemini', costPerMin: 0.008 },
    { value: 'gemini-3.0-flash', label: 'Gemini 3.0 Flash', description: 'Fast Gemini', costPerMin: 0.016 },
    { value: 'gpt-realtime-2.1', label: 'GPT Realtime 2.1', description: 'Speech-to-speech', costPerMin: 0.38, s2s: true },
    { value: 'gpt-realtime-2.1-mini', label: 'GPT Realtime 2.1 Mini', description: 'Fast speech-to-speech', costPerMin: 0.07, s2s: true },
    { value: 'gpt-realtime-2', label: 'GPT Realtime 2', description: 'Speech-to-speech', costPerMin: 0.38, retires: '2027-05-31', s2s: true },
    { value: 'gpt-realtime-1.5', label: 'GPT Realtime 1.5', description: 'Speech-to-speech', costPerMin: 0.345, s2s: true },
    { value: 'gpt-realtime', label: 'GPT Realtime', description: 'Speech-to-speech', costPerMin: 0.345, retires: '2027-01-19', s2s: true },
    { value: 'gpt-realtime-mini', label: 'GPT Realtime Mini', description: 'Fast speech-to-speech', costPerMin: 0.07, retires: '2027-01-19', s2s: true },
    { value: 'grok-voice-3.0', label: 'Grok Voice 3.0', description: 'Speech-to-speech, xAI voices only', costPerMin: 0.135, s2s: true },
] as const;

/** Whether a Retell model ID must be sent as `s2s_model` instead of `model` */
export function isRetellS2SModel(model: string | null | undefined): boolean {
    return !!model && RETELL_LLM_MODELS.some(m => m.value === model && 's2s' in m);
}

// Vapi and ElevenLabs pass LLM usage through at roughly token cost, which works out
// to about 30% of Retell's resale rate for the same model (anchored to ElevenLabs'
// published ~$0.045/min for GPT-5.5 and ~$0.0005/min for GPT-5 Nano). These are
// estimates; the provider bills actual tokens used.

/** LLM models on Vapi (provider + model pairs), from its API description at api.vapi.ai/api-json (checked December 22, 2026) */
export const VAPI_LLM_MODELS = [
    { provider: 'vapi', value: 'sapien', label: 'Sapien', description: "Vapi's own model", costPerMin: null },
    { provider: 'openai', value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Balanced GPT-6', costPerMin: 0.01 },
    { provider: 'openai', value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'Balanced', costPerMin: 0.019 },
    { provider: 'openai', value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', description: 'Low cost', costPerMin: 0.002 },
    { provider: 'openai', value: 'gpt-5.5', label: 'GPT-5.5', description: 'Most capable GPT-5', costPerMin: 0.045 },
    { provider: 'openai', value: 'gpt-5.4', label: 'GPT-5.4', description: 'Strong, balanced', costPerMin: 0.024 },
    { provider: 'openai', value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', description: 'Fast, cheaper', costPerMin: 0.007 },
    { provider: 'openai', value: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Default, lowest cost', costPerMin: 0.001 },
    { provider: 'openai', value: 'gpt-4.1', label: 'GPT-4.1', description: 'Older GPT', costPerMin: 0.014, retires: '2027-01-14' },
    { provider: 'openai', value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', description: 'Older GPT', costPerMin: 0.004, retires: '2027-01-14' },
    { provider: 'openai', value: 'gpt-4o', label: 'GPT-4o', description: 'Older GPT', costPerMin: 0.015, retires: '2027-01-14' },
    { provider: 'openai', value: 'gpt-4o-mini', label: 'GPT-4o Mini', description: 'Older GPT', costPerMin: 0.002, retires: '2027-01-14' },
    { provider: 'anthropic', value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', description: 'Strong reasoning', costPerMin: 0.019 },
    { provider: 'anthropic', value: 'claude-sonnet-5', label: 'Claude Sonnet 5', description: 'Previous Sonnet', costPerMin: 0.019 },
    { provider: 'anthropic', value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', description: 'Fast, low cost', costPerMin: 0.001 },
    { provider: 'anthropic', value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', description: 'Older Sonnet', costPerMin: 0.024 },
    { provider: 'google', value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Latest Gemini', costPerMin: 0.014 },
    { provider: 'google', value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', description: 'Fast Gemini', costPerMin: 0.014 },
    { provider: 'google', value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', description: 'Cheapest Gemini', costPerMin: 0.002 },
    { provider: 'google', value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Previous Gemini', costPerMin: 0.01, retires: '2026-12-01' },
] as const;

/** Vapi's `model.provider` for a model ID (Vapi requires the pair to match) */
export function vapiModelProvider(model: string): 'openai' | 'anthropic' | 'google' | 'vapi' {
    const known = VAPI_LLM_MODELS.find(m => m.value === model);
    if (known) return known.provider;
    if (model.startsWith('claude')) return 'anthropic';
    if (model.startsWith('gemini')) return 'google';
    return 'openai';
}

/** LLM models available on ElevenLabs Agents (billed on top of the platform fee) */
export const ELEVENLABS_LLM_MODELS = [
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', description: 'Default, fast', costPerMin: 0.014 },
    { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', description: 'Runs on Gemini 3.5 Flash now', costPerMin: 0.01, retires: '2026-11-30' },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', description: 'Latest Gemini', costPerMin: 0.014 },
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', description: 'Cheapest Gemini', costPerMin: 0.002 },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', description: 'Balanced, current', costPerMin: 0.019 },
    { value: 'gpt-5.5', label: 'GPT-5.5', description: 'Most capable GPT-5', costPerMin: 0.045 },
    { value: 'gpt-5.4-mini', label: 'GPT-5.4 Mini', description: 'Fast, cheaper', costPerMin: 0.007 },
    { value: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Lowest cost GPT', costPerMin: 0.001 },
    { value: 'gpt-4o', label: 'GPT-4o', description: 'Older GPT', costPerMin: 0.015, retires: '2027-01-14' },
    { value: 'gpt-4o-mini', label: 'GPT-4o Mini', description: 'Older GPT', costPerMin: 0.002, retires: '2027-01-14' },
    { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', description: 'Strong reasoning', costPerMin: 0.019 },
    { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', description: 'Fast, low cost', costPerMin: 0.001 },
    { value: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', description: 'Previous Sonnet', costPerMin: 0.024, retires: '2026-11-30' },
    { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', description: 'Previous Haiku', costPerMin: 0.008 },
] as const;

/**
 * Voice/TTS models available on ElevenLabs Agents. Voice synthesis is included
 * in ElevenLabs' per-minute platform fee, so the model choice adds no cost.
 */
export const ELEVENLABS_VOICE_MODELS = [
    { value: 'eleven_flash_v2', label: 'Flash v2', description: 'Lowest latency, English', costPerMin: 0 },
    { value: 'eleven_flash_v2_5', label: 'Flash v2.5', description: 'Low latency, multilingual', costPerMin: 0 },
    { value: 'eleven_v4_turbo', label: 'v4 Turbo', description: 'Newest, fast', costPerMin: 0 },
    { value: 'eleven_v4', label: 'v4', description: 'Newest, highest quality', costPerMin: 0 },
    { value: 'eleven_v3_conversational', label: 'v3 Conversational', description: 'Tuned for dialogue', costPerMin: 0 },
    { value: 'eleven_multilingual_v2', label: 'Multilingual v2', description: 'Standard multilingual', costPerMin: 0 },
] as const;

export interface ModelOption {
    readonly value: string;
    readonly label: string;
    readonly description: string;
    /** Null when the provider doesn't publish one */
    readonly costPerMin: number | null;
    /** Day the model stops being offered, as YYYY-MM-DD */
    readonly retires?: string;
}

/** Whether a model's retirement day has come */
export function isRetired(model: Pick<ModelOption, 'retires'>, now = new Date()): boolean {
    return !!model.retires && now.toISOString().slice(0, 10) >= model.retires;
}

/** Model name for a dropdown, with its retirement day if it has one */
export function modelLabel(model: Pick<ModelOption, 'label' | 'retires'>): string {
    if (!model.retires) return model.label;
    const day = new Date(`${model.retires}T00:00:00Z`)
        .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    return `${model.label} (retires ${day})`;
}

/** Every LLM we know for a provider, retired ones included (empty for providers without model selection) */
function allLlmModelsFor(provider: VoiceProvider): readonly ModelOption[] {
    switch (provider) {
        case 'retell': return RETELL_LLM_MODELS;
        case 'vapi': return VAPI_LLM_MODELS;
        case 'elevenlabs': return ELEVENLABS_LLM_MODELS;
        case 'bland': return [];
    }
}

/** LLM dropdown options for a provider, without retired models */
export function llmModelsFor(provider: VoiceProvider, now = new Date()): readonly ModelOption[] {
    return allLlmModelsFor(provider).filter(m => !isRetired(m, now));
}

/** A model we know that has been retired, for agents still set to it */
export function retiredLlmModel(provider: VoiceProvider, value: string, now = new Date()): ModelOption | undefined {
    return allLlmModelsFor(provider).find(m => m.value === value && isRetired(m, now));
}

/**
 * Voice model dropdown options for a provider (empty where the voice provider picks it).
 * For Retell, pass the voice ID to get only the models that work with that voice.
 */
export function voiceModelsFor(provider: VoiceProvider, voiceId?: string | null): readonly ModelOption[] {
    switch (provider) {
        case 'retell': return retellVoiceModelsForVoice(voiceId);
        case 'elevenlabs': return ELEVENLABS_VOICE_MODELS;
        default: return [];
    }
}

/**
 * The voice model to show and save: the current one if it works with the voice,
 * else the provider default if that works, else the first model that does ('' if none).
 */
export function fitVoiceModel(provider: VoiceProvider, voiceId: string | null | undefined, current: string | null | undefined): string {
    const options = voiceModelsFor(provider, voiceId);
    if (options.length === 0) return '';
    if (current && options.some(m => m.value === current)) return current;
    const fallback = defaultModelsFor(provider).voiceModel;
    if (options.some(m => m.value === fallback)) return fallback;
    return options[0].value;
}

export interface CostBreakdown {
    platform: number;
    /** null when the voice is part of a speech-to-speech model */
    voice: number | null;
    /** null when the model isn't in our price list (e.g. a retired model on an old agent) */
    llm: number | null;
    telephony: number;
    total: number;
}

/**
 * Estimated per-minute cost for a provider + model selection, or null for
 * providers we don't estimate. Unknown parts are left out of the total.
 */
export function estimateCostPerMin(
    provider: VoiceProvider,
    voiceModel: string,
    llmModel: string,
    voiceId?: string | null,
): CostBreakdown | null {
    let platform: number;
    let voice: number | null;
    let llm: number | null;

    if (provider === 'retell') {
        const llmOption = RETELL_LLM_MODELS.find(m => m.value === llmModel);
        platform = PLATFORM_COST_PER_MIN.retell;
        llm = llmOption?.costPerMin ?? null;
        const voiceProvider = retellVoiceProviderFromId(voiceId);
        voice = llmOption && 's2s' in llmOption
            ? null
            : RETELL_VOICE_MODELS.find(m => m.value === voiceModel)?.costPerMin
                ?? (voiceProvider && voiceProvider !== 'elevenlabs' ? RETELL_STANDARD_VOICE_COST_PER_MIN : null);
    } else if (provider === 'elevenlabs') {
        platform = PLATFORM_COST_PER_MIN.elevenlabs;
        voice = 0;
        llm = ELEVENLABS_LLM_MODELS.find(m => m.value === llmModel)?.costPerMin ?? null;
    } else {
        return null;
    }

    const telephony = TELEPHONY_COST_PER_MIN;
    return { platform, voice, llm, telephony, total: platform + (voice ?? 0) + (llm ?? 0) + telephony };
}

/** Per-minute price for display: "Included" for 0, extra precision for sub-cent prices */
export function formatCostPerMin(cost: number | null): string {
    if (cost === null) return 'price not published';
    if (cost === 0) return 'Included';
    return `$${cost < 0.01 ? cost.toFixed(4) : cost.toFixed(3)}/min`;
}

/** Default ElevenLabs voice ID (Rachel — warm, clear) */
export const ELEVENLABS_DEFAULT_VOICE_ID = 'cjVigY5qzO86Huf0OWal';

/** Estimated telephony cost per minute (Retell/Twilio) */
export const TELEPHONY_COST_PER_MIN = 0.015;
