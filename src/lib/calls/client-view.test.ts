import { describe, it, expect, vi } from 'vitest';
import type { ClientPermissions } from '@/types';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(), createServiceClient: vi.fn() }));
vi.mock('@/lib/auth', () => ({ isAgencyAdmin: () => false }));

const { callForClient } = await import('./client-view');

const call = {
    id: 'c1', client_id: 'client-1', status: 'completed', call_score: 80, agents: { name: 'A' },
    cost_cents: 4242, transcript: 'secret words', summary: 'secret summary', audio_url: 'https://audio',
    transcript_search: "'secret'", topics: ['secret topic'], objections: ['secret objection'], insights: { note: 'secret' },
    metadata: {
        ai_analysis: { call_outcome: 'appointment_booked', action_items: ['secret action'], lead_score: 9 },
        cost_breakdown: [{ product: 'llm', cost: 42 }], vapi_control_url: 'https://control', vapi_listen_url: 'https://listen',
    },
    some_future_column: 'secret',
};
const off = { show_costs: false, show_transcripts: false, allow_playback: false } as ClientPermissions;

describe('callForClient', () => {
    it('sends nothing the agency switched off', () => {
        const text = JSON.stringify(callForClient(call, off));
        for (const hidden of ['4242', 'secret', 'audio', 'control', 'listen', 'cost']) expect(text).not.toContain(hidden);
    });

    it('keeps what a client always sees, including the result', () => {
        expect(callForClient(call, off)).toEqual({
            id: 'c1', client_id: 'client-1', status: 'completed', call_score: 80, agents: { name: 'A' },
            metadata: { ai_analysis: { call_outcome: 'appointment_booked' } },
        });
    });

    it.each([
        ['show_costs', ['cost_cents']], ['show_transcripts', ['transcript', 'summary']], ['allow_playback', ['audio_url']],
    ] as const)('%s adds only its own fields', (permission, fields) => {
        const before = Object.keys(callForClient(call, off));
        const after = Object.keys(callForClient(call, { ...off, [permission]: true }));
        expect(after.filter((k) => !before.includes(k)).sort()).toEqual([...fields].sort());
    });

    it('never sends cost details or call control links, whatever is switched on', () => {
        const all = { show_costs: true, show_transcripts: true, allow_playback: true } as ClientPermissions;
        expect(JSON.stringify(callForClient(call, all))).not.toMatch(/breakdown|control|listen|future/);
    });
});
