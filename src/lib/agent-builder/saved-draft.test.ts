import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDraft, loadDraft, storeDraft, type SavedDraft } from './saved-draft';

let data: Map<string, string>;
beforeEach(() => {
    data = new Map();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
    });
});

const saved: SavedDraft = {
    draft: { name: 'Sophie', provider: 'retell', systemPrompt: 'Be kind', firstMessage: 'Hi', voiceId: '', voiceName: '', voiceModel: '', llmModel: '', language: 'en', integrations: [] },
    messages: [{ id: '1', role: 'user', content: 'A receptionist', timestamp: 1 }],
    voice: { gender: 'female' },
};

describe('saved agent draft', () => {
    it('comes back for the same agency only', () => {
        storeDraft('a', saved);
        expect(loadDraft('a')).toEqual(saved);
        expect(loadDraft('b')).toBeNull();
        clearDraft('a');
        expect(loadDraft('a')).toBeNull();
    });

    it('drops replies that never arrived', () => {
        storeDraft('a', { ...saved, messages: [...saved.messages, { id: '2', role: 'assistant', content: '', timestamp: 2 }] });
        expect(loadDraft('a')?.messages).toHaveLength(1);
    });

    it('ignores anything unusable', () => {
        for (const bad of ['{', 'null', '{}', JSON.stringify({ draft: { name: 'x' }, messages: [] }), JSON.stringify({ ...saved, messages: 'no' })]) {
            data.set('agent_builder_draft:a', bad);
            expect(loadDraft('a')).toBeNull();
        }
    });

    it('does not break when storage is blocked', () => {
        const blocked = () => { throw new Error('blocked'); };
        vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
        expect(() => { storeDraft('a', saved); clearDraft('a'); }).not.toThrow();
        expect(loadDraft('a')).toBeNull();
    });
});
