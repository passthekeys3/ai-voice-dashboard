/** The tools an AI assistant can use to change things. None of them deletes, places a call or starts a campaign. */

import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { createAgentFromDraft } from '@/lib/agents/create-from-draft';
import { readProviderSettings, updateProviderSettings } from '@/lib/agents/provider-settings';
import { checkBuilderLimit } from '@/lib/agent-builder/limits';
import { generateAgentConfigStream, matchVoicesToDescription } from '@/lib/agent-builder/llm';
import type { LLMBuilderResponse, Voice } from '@/lib/agent-builder/types';
import { DEFAULT_CALLS_PER_BATCH, MAX_CALLS_PER_BATCH, MAX_CAMPAIGN_CONTACTS } from '@/lib/campaigns/contacts';
import { createCampaign } from '@/lib/campaigns/create';
import { createClientAccount } from '@/lib/clients/create';
import { MAX_PROMPT_LENGTH, VOICE_PROVIDERS } from '@/lib/constants/config';
import { vapiVoice } from '@/lib/constants/vapi-voices';
import { autoSelectProvider, getProviderKey, noKeyMessage, resolveKeysForNewAgent, resolveProviderApiKeys } from '@/lib/providers/resolve-keys';
import { listVoices } from '@/lib/providers/voices';
import { ServiceError } from '@/lib/service-error';
import { findAgent, findClient } from './read-tools';
import { addTool, requireFeature, type ToolContext } from './tool';

/** Adds something new and touches nothing that exists */
const ADDS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false } as const;

/** Run the agent builder once and return its finished answer. */
async function generateAgent(description: string): Promise<LLMBuilderResponse> {
    if (!process.env.ANTHROPIC_API_KEY) throw new ServiceError(503, 'The agent builder is not available right now.');
    const stream = await generateAgentConfigStream([], description, null, {
        hasGHL: false, hasHubSpot: false, hasGCal: false, hasCalendly: false, hasSlack: false,
    });
    // One JSON object per line; the last one is the result or an error
    const lines = (await new Response(stream).text()).trim().split('\n');
    const last = JSON.parse(lines[lines.length - 1]) as { type: string; data?: LLMBuilderResponse; error?: string };
    if (last.type !== 'result' || !last.data) {
        throw new ServiceError(502, last.error || 'The agent builder did not finish. Please try again.');
    }
    return last.data;
}

const describeVoice = (v: Voice) =>
    `${v.name} (${[v.gender, v.accent, `ID ${v.id}`].filter(Boolean).join(', ')})`;

/** Find a voice by its ID or name. When nothing matches, the error lists voices that exist. */
export function pickVoice(voices: Voice[], wanted: string): Voice {
    const text = wanted.trim().toLowerCase();
    const byId = voices.find((v) => v.id.toLowerCase() === text);
    if (byId) return byId;
    const byName = voices.filter((v) => v.name.toLowerCase() === text);
    if (byName.length === 1) return byName[0];
    if (byName.length > 1) {
        throw new ServiceError(400, `Several voices have that name: ${byName.slice(0, 10).map(describeVoice).join('; ')}.`);
    }
    const words = text.split(/\W+/).filter(Boolean);
    const score = (v: Voice) => {
        const traits = `${v.name} ${v.gender ?? ''} ${v.accent ?? ''} ${v.age ?? ''}`.toLowerCase().split(/\W+/);
        return words.filter((w) => traits.includes(w)).length;
    };
    const closest = [...voices].sort((a, b) => score(b) - score(a)).slice(0, 10);
    throw new ServiceError(400, closest.length > 0
        ? `No voice is called "${wanted}". Some that are available: ${closest.map(describeVoice).join('; ')}.`
        : 'No voices are available for this agent.');
}

export function addWriteTools(server: McpServer, ctx: ToolContext): void {
    const { user, service } = ctx;
    const agencyId = user.agency.id;

    addTool(server, ctx, {
        name: 'draft_agent',
        title: 'Draft a voice agent',
        description: "Writes a new voice agent from a plain-English description and saves it as an inactive draft, optionally for a client. The draft is created in the agency's voice provider account. It gets no phone number and takes no calls.",
        input: z.object({
            description: z.string().trim().min(10).max(5000).describe('What the agent should do: the business, its services, hours, tone, and what to ask callers'),
            client_id: z.uuid().optional().describe('Client the agent is for'),
            name: z.string().trim().min(1).max(100).optional().describe('Name for the agent; one is chosen when left out'),
            provider: z.enum(VOICE_PROVIDERS).optional().describe('Voice provider to create it with'),
        }),
        annotations: { ...ADDS, openWorldHint: true },
        run: async (args) => {
            const client = args.client_id ? await findClient(ctx, args.client_id) : null;

            // Settle the provider first, so a missing key fails before paying for a generation
            const keys = await resolveKeysForNewAgent(service, agencyId, client?.id);
            if (args.provider && !getProviderKey(keys, args.provider)) {
                throw new ServiceError(400, `This account has no ${args.provider} API key.`);
            }
            const provider = args.provider ?? autoSelectProvider(keys)?.provider;
            if (!provider) throw new ServiceError(400, noKeyMessage(user.agency.plan_type));

            const limit = await checkBuilderLimit(agencyId);
            if (limit) throw new ServiceError(429, limit.message);

            const { message, updates } = await generateAgent(args.description);
            if (!updates?.systemPrompt) {
                throw new ServiceError(400, message ? `The agent builder needs more detail: ${message}` : 'The agent builder could not write an agent from that description.');
            }

            // Bland agents have no voice setting
            const voice = provider === 'bland'
                ? undefined
                : matchVoicesToDescription(updates.voiceCharacteristics ?? {}, await listVoices(keys, provider))[0];
            if (provider !== 'bland' && !voice) throw new ServiceError(502, `Could not load voices from ${provider}. Please try again.`);

            const name = args.name || updates.name || 'New agent';
            const created = await createAgentFromDraft(service, user, {
                client_id: client?.id,
                draft: {
                    name,
                    provider,
                    systemPrompt: updates.systemPrompt,
                    firstMessage: updates.firstMessage,
                    language: updates.language,
                    voiceId: voice?.voice_id,
                    voiceName: voice?.name,
                },
            }, { isActive: false });

            return {
                agent_id: created.agent_id,
                name,
                provider: created.provider,
                client,
                is_active: false,
                greeting: updates.firstMessage ?? '',
                prompt: updates.systemPrompt,
                voice: voice ? { id: voice.voice_id, name: voice.name } : null,
                note: 'Saved as an inactive draft. To use it, open the agent in BuildVoiceAI, switch it to Active, save, and give it a phone number.',
            };
        },
    });

    addTool(server, ctx, {
        name: 'update_agent',
        title: 'Update a voice agent',
        description: "Replaces a voice agent's prompt, greeting or voice at its provider. The change applies to the agent's next calls. Returns the previous values.",
        input: z.object({
            agent_id: z.uuid().describe('Agent ID'),
            prompt: z.string().trim().min(1).max(MAX_PROMPT_LENGTH).optional().describe('The complete new prompt; it replaces the current one'),
            greeting: z.string().trim().min(1).max(1000).optional().describe('What the agent says first'),
            voice: z.string().trim().min(1).max(200).optional().describe('Voice name or ID'),
        }),
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
        run: async (args) => {
            const { prompt, greeting, voice: wantedVoice } = args;
            if (prompt === undefined && greeting === undefined && wantedVoice === undefined) {
                throw new ServiceError(400, 'Nothing to change: give a prompt, a greeting or a voice.');
            }
            const agent = await findAgent(ctx, args.agent_id);
            if (agent.provider === 'bland' && (greeting !== undefined || wantedVoice !== undefined)) {
                throw new ServiceError(400, "A Bland agent's greeting and voice can only be changed in Bland. Its prompt can be changed here.");
            }

            const before = await readProviderSettings(service, agencyId, agent);
            if (agent.provider === 'retell' && !before.llm_id && (prompt !== undefined || greeting !== undefined)) {
                throw new ServiceError(400, "This agent's prompt and greeting are managed in Retell's own editor, so they cannot be changed here.");
            }

            let voice: Voice | undefined;
            if (wantedVoice !== undefined) {
                const keys = await resolveProviderApiKeys(service, agencyId, agent.client_id);
                voice = pickVoice(await listVoices(keys, agent.provider), wantedVoice);
            }

            const { live } = await updateProviderSettings(service, agencyId, agent.id, {
                ...(prompt !== undefined && { prompt }),
                ...(greeting !== undefined && { first_message: greeting }),
                ...(voice && { voice_id: voice.id }),
                ...(voice && agent.provider === 'vapi' && { voice_provider: vapiVoice(voice.id).provider }),
            });

            return {
                agent_id: agent.id,
                name: agent.name,
                changed: [prompt !== undefined && 'prompt', greeting !== undefined && 'greeting', voice && 'voice'].filter(Boolean),
                ...(voice && { voice: { id: voice.id, name: voice.name } }),
                previous: {
                    ...(prompt !== undefined && { prompt: before.prompt ?? '' }),
                    ...(greeting !== undefined && { greeting: before.first_message ?? '' }),
                    ...(voice && { voice_id: before.voice_id ?? '' }),
                },
                applied_to_calls: live,
                ...(!live && { note: 'Saved, but Retell did not publish it, so calls still use the old version. Saving the agent in BuildVoiceAI tries again.' }),
            };
        },
    });

    addTool(server, ctx, {
        name: 'create_client',
        title: 'Create a client',
        description: 'Adds a new client to the agency. It does not send an invitation or set up billing.',
        input: z.object({
            name: z.string().trim().min(1).max(100).describe('Business name'),
            email: z.email().max(255).describe('Contact email'),
        }),
        annotations: { ...ADDS, openWorldHint: false },
        run: async (args) => {
            const client = await createClientAccount(service, user.agency, args);
            return { client_id: client.id, name: client.name, email: client.email };
        },
    });

    addTool(server, ctx, {
        name: 'draft_campaign',
        title: 'Draft a call campaign',
        description: "Sets up an outbound call campaign and saves it paused, so nobody is called. Invalid numbers, duplicates and numbers on the agency's do-not-call list are left out. A person starts it from the Campaigns page in BuildVoiceAI.",
        input: z.object({
            name: z.string().trim().min(1).max(120).describe('Campaign name'),
            agent_id: z.uuid().describe('Agent that will make the calls'),
            contacts: z.array(z.object({
                phone: z.string().max(40).describe('Phone number, with country code when outside the US'),
                name: z.string().max(200).optional().describe('Contact name'),
                variables: z.record(z.string().max(50), z.string().max(500)).optional().describe('Details the agent can use in the call'),
            })).min(1).max(MAX_CAMPAIGN_CONTACTS).describe('People to call'),
            consent_confirmed: z.literal(true).describe('The user has confirmed that every contact agreed to be called'),
            from_number_id: z.uuid().optional().describe("Phone number ID to call from; the agent's own number when left out"),
            calls_per_batch: z.number().int().min(1).max(MAX_CALLS_PER_BATCH).default(DEFAULT_CALLS_PER_BATCH).describe('How many calls go out at a time'),
        }),
        annotations: { ...ADDS, openWorldHint: false },
        run: async (args) => {
            requireFeature(user, 'outbound_campaigns', 'Outbound campaigns are');
            const { campaign, summary } = await createCampaign(service, user, args, { draft: true });
            return {
                campaign_id: campaign.id,
                name: campaign.name,
                status: 'paused',
                contacts: summary.scheduled,
                skipped_invalid: summary.skipped_invalid,
                skipped_duplicates: summary.skipped_duplicates,
                skipped_do_not_call: summary.skipped_do_not_call,
                note: 'Nobody has been called. Press Resume on the Campaigns page in BuildVoiceAI to start.',
            };
        },
    });
}
