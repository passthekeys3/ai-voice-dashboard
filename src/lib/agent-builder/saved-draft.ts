/**
 * Keeps an unsaved agent in the browser while its maker goes to get a voice account, so a
 * reload or a closed tab does not lose it. Browser only; blocked storage is ignored.
 */

import type { AgentDraft, BuilderMessage, VoiceCharacteristics } from './types';

export interface SavedDraft {
    draft: AgentDraft;
    messages: BuilderMessage[];
    voice: VoiceCharacteristics | null;
}

const key = (agencyId: string) => `agent_builder_draft:${agencyId}`;
const isText = (v: unknown): v is string => typeof v === 'string';

export function loadDraft(agencyId: string): SavedDraft | null {
    try {
        const saved = JSON.parse(localStorage.getItem(key(agencyId)) || 'null');
        const draft = saved?.draft;
        // Every text field is rendered or edited, so one bad value means the whole thing is unusable
        if (!draft || ![draft.name, draft.provider, draft.systemPrompt, draft.firstMessage, draft.language].every(isText)) return null;
        if (!draft.systemPrompt.trim() || !Array.isArray(draft.integrations) || !Array.isArray(saved.messages)) return null;
        const messages = saved.messages.filter((m: Partial<BuilderMessage> | null) => m && isText(m.id) && isText(m.content) && m.content);
        return { draft, messages, voice: saved.voice && typeof saved.voice === 'object' ? saved.voice : null };
    } catch {
        return null;
    }
}

export function storeDraft(agencyId: string, saved: SavedDraft): void {
    try {
        localStorage.setItem(key(agencyId), JSON.stringify(saved));
    } catch { /* blocked or full */ }
}

export function clearDraft(agencyId: string): void {
    try {
        localStorage.removeItem(key(agencyId));
    } catch { /* blocked */ }
}
