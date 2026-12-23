import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { SuccessCriterion } from '@/types';
import { CLAUDE_EFFORT } from './models';

type Req = { system: string; output_config: { effort: string; format: { type: string; schema: unknown } } };
const requests: Req[] = [];
const options: ({ signal?: AbortSignal } | undefined)[] = [];
let reply = '';
let stopReason = 'end_turn';

function message() {
    return { content: [{ type: 'text', text: reply }], stop_reason: stopReason, usage: { input_tokens: 10, output_tokens: 5 } };
}

vi.mock('@anthropic-ai/sdk', () => ({
    APIError: class extends Error {},
    default: class {
        messages = {
            create: async (req: Req, opts?: { signal?: AbortSignal }) => {
                requests.push(req);
                options.push(opts);
                return message();
            },
            stream: (req: Req) => {
                requests.push(req);
                return {
                    async *[Symbol.asyncIterator]() {
                        yield { type: 'content_block_delta', delta: { type: 'text_delta', text: reply } };
                    },
                    finalMessage: async () => message(),
                };
            },
        };
    },
}));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: async () => ({ agency: { id: 'agency-1' } }),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/supabase/server', () => ({
    createClient: async () => ({
        from: () => {
            const query = {
                select: () => query,
                eq: () => query,
                order: () => query,
                update: () => query,
                single: async () => ({ data: { id: 'a', name: 'Agent', config: {} }, error: null }),
                limit: async () => ({ data: Array.from({ length: 5 }, () => ({ summary: 'call' })), error: null }),
            };
            return query;
        },
    }),
}));

process.env.ANTHROPIC_API_KEY = 'test';
const { analyzeCallTranscript } = await import('@/lib/analysis/call-analyzer');
const { evaluateConversation } = await import('@/lib/testing/evaluator');
const { generateScenariosStream } = await import('@/lib/testing/scenario-generator');
const { generateWorkflowStream } = await import('@/lib/workflows/ai-builder');
const { GET: getSuggestions } = await import('@/app/api/agents/[id]/suggestions/route');

const analyze = () => analyzeCallTranscript('a transcript long enough to be worth analyzing, certainly');
const evaluate = (criteria: SuccessCriterion[] = [{ criterion: 'Greets the caller', type: 'must_pass' }]) => evaluateConversation({
    transcript: [], successCriteria: criteria, scenario: 's', agentSystemPrompt: 'p',
});
const suggest = async () => (await getSuggestions(
    new NextRequest('http://localhost/x?refresh=true'),
    { params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111111' }) },
)).json();

async function lastEvent(stream: ReadableStream<Uint8Array>) {
    const lines = (await new Response(stream).text()).trim().split('\n');
    return JSON.parse(lines[lines.length - 1]);
}
const generateCases = async () => lastEvent(await generateScenariosStream('prompt'));
const buildWorkflow = async () => lastEvent(await generateWorkflowStream(
    'log calls', { ghl: 'not_connected', hubspot: 'not_connected', google_calendar: 'not_connected', calendly: 'unavailable', slack: 'unavailable', sms: 'unavailable' }, [],
));

/** Every object in the schema must be closed and list what is required. */
function checkSchema(node: unknown) {
    if (!node || typeof node !== 'object') return;
    const schema = node as Record<string, unknown>;
    if (schema.type === 'object') {
        expect(schema.additionalProperties).toBe(false);
        expect(Array.isArray(schema.required)).toBe(true);
    }
    for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'maxItems', 'nullable']) {
        expect(schema).not.toHaveProperty(key);
    }
    Object.values(schema).forEach(checkSchema);
}

const analysis = {
    sentiment: 'positive', sentiment_score: 90, topics: [], objections: [], action_items: [],
    summary: 'Good call', lead_score: 80, call_outcome: 'info_requested',
};
const cases = { test_cases: [{ name: 'n', scenario: 's', success_criteria: [{ criterion: 'c', type: 'must_pass' }], tags: [], suggested_persona: 'neutral' }] };
const workflow = {
    message: 'ok',
    workflow: {
        name: 'w', description: 'd', trigger: 'call_ended', conditions: [],
        actions: [{ type: 'webhook', config: { url: 'https://x.test', headers: [{ name: 'x-custom-a', value: '1' }] } }],
    },
};

beforeEach(() => {
    requests.length = 0;
    options.length = 0;
    stopReason = 'end_turn';
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('structured outputs', () => {
    it.each([
        ['call analysis', analyze, analysis],
        ['evaluator', () => evaluate(), { criteria_results: [] }],
        ['suggestions', suggest, { suggestions: [] }],
        ['scenario generator', generateCases, cases],
        ['workflow builder', buildWorkflow, workflow],
    ])('%s asks for a closed JSON schema at the same effort', async (_name, run, body) => {
        reply = JSON.stringify(body);
        await run();

        const { output_config, system } = requests[0];
        expect(output_config.effort).toBe(CLAUDE_EFFORT);
        expect(output_config.format.type).toBe('json_schema');
        checkSchema(output_config.format.schema);
        expect(system).not.toMatch(/valid JSON|JSON array/i);
    });

    it.each(['refusal', 'max_tokens', 'schema_enforcement_failed'])('fails cleanly on %s, even if the text parses', async (reason) => {
        stopReason = reason;

        reply = JSON.stringify(analysis);
        expect(await analyze()).toBeNull();
        reply = JSON.stringify({ criteria_results: [] });
        expect(await evaluate()).toBeNull();
        reply = JSON.stringify({ suggestions: [{ title: 't', description: 'd', priority: 'low' }] });
        expect((await suggest()).data).toEqual({ suggestions: [], reason: 'Failed to generate suggestions' });
        reply = JSON.stringify(cases);
        expect((await generateCases()).type).toBe('error');
        reply = JSON.stringify(workflow);
        expect((await buildWorkflow()).type).toBe('error');
    });

    it('returns parsed results', async () => {
        reply = JSON.stringify(analysis);
        expect(await analyze()).toEqual(analysis);
        reply = JSON.stringify(cases);
        expect((await generateCases()).cases).toEqual(cases.test_cases);
        reply = JSON.stringify(workflow);
        expect((await buildWorkflow()).data.workflow.actions[0].config.headers).toEqual({ 'x-custom-a': '1' });
    });

    it('cancels the analysis request on timeout', async () => {
        reply = JSON.stringify(analysis);
        await analyze();
        expect(options[0]?.signal).toBeInstanceOf(AbortSignal);
    });
});

describe('evaluator score', () => {
    const criteria = [
        { criterion: 'Alpha', type: 'must_pass' as const },
        { criterion: 'Bravo', type: 'must_not_fail' as const },
        { criterion: 'Charlie', type: 'should_pass' as const },
    ];
    const results = (passed: boolean[], quality: number) => JSON.stringify({
        criteria_results: criteria.map((c, i) => ({ ...c, passed: passed[i], reasoning: '' })),
        quality_adjustment: quality,
        overall_score: 1, // ignored: the score is computed, not asked for
    });

    it.each([
        [[true, true, true], 0, 75],
        [[false, true, false], 0, 55],
        [[true, false, true], -10, 40],
        [[false, false, false], -10, 20],
        [[true, true, true], 50, 85], // adjustment is limited to 10
    ])('%j with quality %i scores %i', async (passed, quality, score) => {
        reply = results(passed, quality);
        expect((await evaluate(criteria))?.overallScore).toBe(score);
    });
});
