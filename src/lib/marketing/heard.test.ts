import { describe, it, expect } from 'vitest';
import { heardMetadata, isAiSource } from './heard';

describe('heardMetadata', () => {
    it('keeps an AI choice and a cleaned prompt', () => {
        expect(heardMetadata('chatgpt', '  best white label\n voice AI <b>platform</b> ')).toEqual({
            heard_from: 'chatgpt',
            ai_prompt: 'best white label voice AI b platform /b',
        });
    });
    it('drops the prompt for non-AI choices', () => {
        expect(heardMetadata('youtube', 'anything')).toEqual({ heard_from: 'youtube' });
    });
    it('ignores unknown or missing choices', () => {
        expect(heardMetadata('tiktok', 'x')).toEqual({});
        expect(heardMetadata(undefined, undefined)).toEqual({});
        expect(heardMetadata(42, null)).toEqual({});
    });
    it('caps the prompt at 500 characters', () => {
        expect(heardMetadata('claude', 'a'.repeat(900)).ai_prompt).toHaveLength(500);
    });
    it('knows which choices are AI assistants', () => {
        expect(isAiSource('perplexity')).toBe(true);
        expect(isAiSource('search')).toBe(false);
    });
});
