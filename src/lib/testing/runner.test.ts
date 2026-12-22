import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TestCase } from '@/types';
import { executeTestRun } from './runner';

vi.mock('./simulator', () => ({
    simulateConversation: async () => ({ transcript: [], turnCount: 0, totalInputTokens: 2_000_000, totalOutputTokens: 1_000_000 }),
}));
vi.mock('./evaluator', () => ({
    evaluateConversation: async () => ({ criteriaResults: [], overallScore: 70, inputTokens: 1_000_000, outputTokens: 500_000 }),
    determinePassFail: () => 'passed',
}));

describe('executeTestRun cost estimate', () => {
    it('prices simulator tokens as Haiku and evaluator tokens as Sonnet', async () => {
        const updates: Record<string, unknown>[] = [];
        const query = {
            update: (row: Record<string, unknown>) => { updates.push(row); return query; },
            eq: () => query,
        };

        await executeTestRun({
            runId: 'run-1',
            testCases: [{ id: 'c1', name: 'case', scenario: 's', success_criteria: [] } as unknown as TestCase],
            agentPrompt: 'p',
            supabase: { from: () => query } as unknown as SupabaseClient,
            onProgress: () => {},
        });

        // Haiku: 2 x $0.10 + 1 x $0.50 = $0.70. Sonnet: 1 x $2 + 0.5 x $10 = $7.00
        expect(updates.at(-1)).toMatchObject({
            estimated_cost_cents: 770,
            total_input_tokens: 3_000_000,
            total_output_tokens: 1_500_000,
        });
    });
});
