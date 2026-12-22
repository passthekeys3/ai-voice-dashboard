-- ElevenLabs was added in the app (049, 051) but these two rules still refused its rows, so an
-- ElevenLabs agent was created at ElevenLabs and then failed to save here.
-- Keep the list the same as VOICE_PROVIDERS in src/lib/constants/config.ts.

alter table public.agents
    drop constraint if exists agents_provider_check,
    add constraint agents_provider_check check (provider in ('retell', 'vapi', 'bland', 'elevenlabs'));

alter table public.calls
    drop constraint if exists calls_provider_check,
    add constraint calls_provider_check check (provider in ('retell', 'vapi', 'bland', 'elevenlabs'));
