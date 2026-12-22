/**
 * Test Conversation Evaluator
 *
 * Uses Claude Sonnet to evaluate a simulated conversation against success criteria.
 * Returns per-criterion pass/fail with reasoning, overall score, and summary.
 * The model judges each criterion; the overall score is computed here.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { TranscriptMessage, SuccessCriterion, CriterionResult } from '@/types';
import { CLAUDE_SMART_MODEL, CLAUDE_EFFORT, isUnusableReply } from '@/lib/ai/models';

const MAX_EVAL_TOKENS = 4096; // includes thinking

let anthropicClient: Anthropic | null = null;

function getClient(): Anthropic {
    if (!anthropicClient) {
        const apiKey = process.env.ANTHROPIC_API_KEY;
        if (!apiKey) {
            throw new Error('ANTHROPIC_API_KEY not configured');
        }
        anthropicClient = new Anthropic({ apiKey });
    }
    return anthropicClient;
}

export interface EvaluationResult {
    criteriaResults: CriterionResult[];
    overallScore: number;
    evaluationSummary: string;
    sentiment: 'positive' | 'neutral' | 'negative';
    topics: string[];
    inputTokens: number;
    outputTokens: number;
}

const EVALUATION_SYSTEM_PROMPT = `You are an expert QA evaluator for voice AI agents. Analyze this simulated conversation and evaluate each success criterion.

- criteria_results: one entry per criterion, with the criterion text exactly as given and a 1-2 sentence reasoning
- quality_adjustment: a whole number from -10 to 10. Up to +10 for natural, empathetic conversation; down to -10 for robotic, repetitive responses
- evaluation_summary: 2-3 sentence summary of agent performance`;

const EVALUATION_SCHEMA = {
    type: 'object',
    properties: {
        criteria_results: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    criterion: { type: 'string' },
                    type: { type: 'string', enum: ['must_pass', 'should_pass', 'must_not_fail'] },
                    passed: { type: 'boolean' },
                    reasoning: { type: 'string' },
                },
                required: ['criterion', 'type', 'passed', 'reasoning'],
                additionalProperties: false,
            },
        },
        quality_adjustment: { type: 'integer' },
        evaluation_summary: { type: 'string' },
        sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] },
        topics: { type: 'array', items: { type: 'string' } },
    },
    required: ['criteria_results', 'quality_adjustment', 'evaluation_summary', 'sentiment', 'topics'],
    additionalProperties: false,
};

/**
 * Start at 70 (a functioning agent), -15 per failed must_pass, -25 per violated
 * must_not_fail, +5 per passed should_pass, plus the conversation quality
 * adjustment (-10 to +10). Clamped to 0-100.
 */
function scoreCriteria(results: CriterionResult[], qualityAdjustment: number): number {
    let score = 70 + Math.max(-10, Math.min(10, Math.round(qualityAdjustment)));
    for (const { type, passed } of results) {
        if (type === 'must_pass' && !passed) score -= 15;
        if (type === 'must_not_fail' && !passed) score -= 25;
        if (type === 'should_pass' && passed) score += 5;
    }
    return Math.max(0, Math.min(100, score));
}

export async function evaluateConversation(params: {
    transcript: TranscriptMessage[];
    successCriteria: SuccessCriterion[];
    scenario: string;
    agentSystemPrompt: string;
}): Promise<EvaluationResult | null> {
    const { transcript, successCriteria, scenario, agentSystemPrompt } = params;

    if (!process.env.ANTHROPIC_API_KEY) {
        console.warn('Evaluator: ANTHROPIC_API_KEY not set — skipping evaluation');
        return null;
    }

    if (successCriteria.length === 0) {
        return null;
    }

    try {
        const client = getClient();

        // Format transcript for evaluation
        const transcriptText = transcript
            .map(m => `${m.role === 'agent' ? 'Agent' : 'Caller'}: ${m.content}`)
            .join('\n');

        const criteriaList = successCriteria
            .map(c => `- [${c.type}] ${c.criterion}`)
            .join('\n');

        const userPrompt = `Agent's system prompt (first 3000 chars):
${agentSystemPrompt.slice(0, 3000)}

Test scenario:
${scenario}

Success criteria to evaluate:
${criteriaList}

Simulated conversation:
${transcriptText}`;

        const response = await client.messages.create({
            model: CLAUDE_SMART_MODEL,
            max_tokens: MAX_EVAL_TOKENS,
            output_config: {
                effort: CLAUDE_EFFORT,
                format: { type: 'json_schema', schema: EVALUATION_SCHEMA },
            },
            system: EVALUATION_SYSTEM_PROMPT,
            messages: [{ role: 'user', content: userPrompt }],
        });
        if (isUnusableReply('test evaluator', response.stop_reason)) return null;

        const textBlock = response.content.find(b => b.type === 'text');
        if (!textBlock || textBlock.type !== 'text') {
            return null;
        }

        const parsed = parseEvaluationResponse(textBlock.text, successCriteria);
        if (!parsed) return null;

        return {
            ...parsed,
            inputTokens: response.usage.input_tokens,
            outputTokens: response.usage.output_tokens,
        };
    } catch (error) {
        console.error('Evaluation failed:', error instanceof Error ? error.message : 'Unknown error');
        return null;
    }
}

function parseEvaluationResponse(
    text: string,
    expectedCriteria: SuccessCriterion[],
): Omit<EvaluationResult, 'inputTokens' | 'outputTokens'> | null {
    try {
        const raw = JSON.parse(text);

        // Parse criteria results
        const criteriaResults: CriterionResult[] = [];
        if (Array.isArray(raw.criteria_results)) {
            for (const cr of raw.criteria_results) {
                if (!cr.criterion || typeof cr.passed !== 'boolean') continue;
                criteriaResults.push({
                    criterion: String(cr.criterion).slice(0, 500),
                    type: ['must_pass', 'should_pass', 'must_not_fail'].includes(cr.type) ? cr.type : 'must_pass',
                    passed: cr.passed,
                    reasoning: String(cr.reasoning || '').slice(0, 500),
                });
            }
        }

        // If LLM missed some criteria, add them as unevaluated
        for (const expected of expectedCriteria) {
            const expectedLower = expected.criterion.toLowerCase();
            const found = criteriaResults.find(cr => {
                const crLower = cr.criterion.toLowerCase();
                // Check both directions for substring match (handles LLM rephrasing)
                return crLower.includes(expectedLower.slice(0, 40))
                    || expectedLower.includes(crLower.slice(0, 40));
            });
            if (!found) {
                criteriaResults.push({
                    criterion: expected.criterion,
                    type: expected.type,
                    passed: false,
                    reasoning: 'Could not be evaluated from the conversation.',
                });
            }
        }

        const overallScore = scoreCriteria(
            criteriaResults,
            typeof raw.quality_adjustment === 'number' ? raw.quality_adjustment : 0,
        );

        const evaluationSummary = typeof raw.evaluation_summary === 'string'
            ? raw.evaluation_summary.slice(0, 500)
            : '';

        const sentiment = ['positive', 'neutral', 'negative'].includes(raw.sentiment)
            ? raw.sentiment as 'positive' | 'neutral' | 'negative'
            : 'neutral';

        const topics = Array.isArray(raw.topics)
            ? raw.topics.filter((t: unknown) => typeof t === 'string').slice(0, 5) as string[]
            : [];

        return { criteriaResults, overallScore, evaluationSummary, sentiment, topics };
    } catch {
        return null;
    }
}

/**
 * Determine if a test passed based on evaluation results.
 */
export function determinePassFail(criteriaResults: CriterionResult[], overallScore: number): 'passed' | 'failed' {
    // Fail if any must_pass criterion failed
    const mustPassFailed = criteriaResults.some(cr => cr.type === 'must_pass' && !cr.passed);
    if (mustPassFailed) return 'failed';

    // Fail if any must_not_fail criterion was violated
    const mustNotFailViolated = criteriaResults.some(cr => cr.type === 'must_not_fail' && !cr.passed);
    if (mustNotFailViolated) return 'failed';

    // Fail if overall score is too low
    if (overallScore < 50) return 'failed';

    return 'passed';
}
