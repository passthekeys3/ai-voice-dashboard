/**
 * AI Workflow Builder - Natural Language → Workflow Generation
 *
 * Uses Claude to generate complete workflow configurations from plain English descriptions.
 * Follows the same streaming pattern as the Agent Builder (llm.ts).
 */

import Anthropic from '@anthropic-ai/sdk';
import { APIError } from '@anthropic-ai/sdk';
import type { WorkflowTrigger, WorkflowCondition, WorkflowAction } from '@/types';
import { ALLOWED_TRIGGERS } from '@/lib/workflows/constants';
import { aiActionTypes, CONNECTION_LABELS, type ConnectionKey, type WorkflowConnections } from '@/lib/workflows/connections';
import { CLAUDE_FAST_MODEL, CLAUDE_EFFORT, isUnusableReply } from '@/lib/ai/models';

const MAX_OUTPUT_TOKENS = 8192; // includes thinking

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

export interface AIWorkflowResponse {
    message: string;
    workflow: {
        name: string;
        description: string;
        trigger: WorkflowTrigger;
        conditions: WorkflowCondition[];
        actions: WorkflowAction[];
    } | null;
}

const SYSTEM_PROMPT = `You are an expert workflow automation builder for a voice AI call center platform. You help users create post-call automation workflows by generating complete workflow configurations from natural language descriptions.

## Platform Context
This platform manages AI voice agents that make and receive phone calls. After each call, workflows can automatically run actions like logging data to CRMs, booking appointments, sending notifications, tagging contacts, etc.

## Your reply
Give a brief "message" explaining the workflow you created and why you chose these actions, plus the "workflow" itself with a short name and a one-sentence description.

If the user's request is unclear or you need more information, set "workflow" to null and ask a clarifying question in "message".

## Available Triggers
- "call_ended" — Fires when any call ends (most common, use as default)
- "call_started" — Fires when any call starts
- "inbound_call_started" — Fires when an inbound call starts
- "inbound_call_ended" — Fires when an inbound call ends
- "call_analyzed" — Fires after the provider's post-call analysis arrives (use when you need extracted fields like {{extracted.caller_email}}; Retell only)

## Condition Fields
Use these to filter which calls trigger the workflow:
- "status" — Call completion status: "completed", "failed", "busy", "no_answer"
- "sentiment" — AI-detected sentiment: "positive", "neutral", "negative"
- "duration_seconds" — Call duration in seconds (number)
- "direction" — "inbound" or "outbound"
- "from_number" — Caller's phone number (string)
- "to_number" — Called phone number (string)
- "cost_cents" — Call cost in cents (number)
- "agent_name" — Name of the AI agent (string)
- "summary" — Call summary text (string, use "contains" operator)
- "transcript" — Full transcript text (string, use "contains" operator)

## Condition Operators
- "==" — equals
- "!=" — not equals
- ">" — greater than (for numbers)
- "<" — less than (for numbers)
- ">=" — greater or equal
- "<=" — less or equal
- "contains" — text contains substring
- "not_contains" — text does not contain substring

## Available Template Variables
Use these in action configs (they get replaced with actual call data at runtime):
- {{from_number}} — Caller's phone number
- {{to_number}} — Called number
- {{duration}} or {{duration_seconds}} — Call duration in seconds
- {{duration_minutes}} — Duration in minutes (rounded)
- {{status}} — Call status
- {{sentiment}} — Detected sentiment
- {{summary}} — AI call summary
- {{transcript}} — Full transcript
- {{agent_name}} — Agent name
- {{call_id}} — Unique call ID
- {{direction}} — inbound/outbound
- {{started_at}} — Call start timestamp
- {{ended_at}} — Call end timestamp

## Available Action Types

### GoHighLevel (GHL) Actions
Only suggest these if the user has GHL connected:
- "ghl_log_call" — Log call to GHL contact. Config: {}
- "ghl_create_contact" — Create GHL contact. Config: {}
- "ghl_upsert_contact" — Find or create contact with call data. Config: {}
- "ghl_add_call_note" — Add call summary as note. Config: {}
- "ghl_add_tags" — Auto-tag contact. Config: { "always_add": "tag1, tag2", "positive_tags": "", "negative_tags": "", "short_call_tags": "", "long_call_tags": "" } (comma-separated; short is 30 seconds or less, long is 5 minutes or more)
- "ghl_update_pipeline" — Move deal in pipeline. Config: { "pipeline_id": "", "default_stage_id": "", "positive_stage_id": "", "negative_stage_id": "" }
- "ghl_lead_score" — Calculate and store lead score. Config: {}
- "ghl_book_appointment" — Book the calendar's next open time. Config: { "calendar_id": "", "appointment_title": "", "notes": "", "days_ahead": "7" }
- "ghl_cancel_appointment" — Cancel appointment. Only suggest if the user has its ID. Config: { "appointment_id": "" }
- "ghl_trigger_workflow" — Trigger GHL automation. Config: { "workflow_id": "" }
- "ghl_update_contact_field" — Update custom field. Config: { "field_key": "", "value_template": "{{summary}}" }

### HubSpot Actions
Only suggest these if the user has HubSpot connected:
- "hubspot_log_call" — Log call engagement. Config: {}
- "hubspot_create_contact" — Create HubSpot contact. Config: { "first_name": "", "lead_status": "NEW" }
- "hubspot_update_contact" — Update contact properties. Config: { "default_lead_status": "", "positive_lead_status": "", "negative_lead_status": "", "custom_property_name": "", "custom_property_value": "" }
- "hubspot_upsert_contact" — Find or create contact. Config: {}
- "hubspot_add_call_note" — Add call summary as note. Config: {}
- "hubspot_add_tags" — Apply tags. Config: same as ghl_add_tags
- "hubspot_update_pipeline" — Create/move deal. Config: { "pipeline_id": "", "default_stage_id": "", "positive_stage_id": "", "negative_stage_id": "" }
- "hubspot_lead_score" — Calculate lead score. Config: {}
- "hubspot_book_appointment" — Schedule a meeting at a fixed hour, without checking free times. Config: { "meeting_title": "", "description": "", "days_ahead": "1", "preferred_hour": "10", "duration_minutes": "30" }
- "hubspot_cancel_appointment" — Cancel meeting. Only suggest if the user has its ID. Config: { "meeting_id": "" }
- "hubspot_trigger_workflow" — Enroll in HubSpot workflow. Config: { "workflow_id": "" }
- "hubspot_update_contact_field" — Set contact property. Config: { "property_name": "", "value_template": "" }

### Google Calendar Actions
Only suggest if Google Calendar is connected:
- "gcal_book_event" — Find next slot and book. Config: { "event_title": "", "description": "", "duration_minutes": "30", "days_ahead": "7", "start_hour": "9", "end_hour": "17", "timezone": "", "attendee_email": "", "calendar_id": "" } (leave calendar_id empty for the default calendar)
- "gcal_cancel_event" — Cancel event. Only suggest if the user has its ID. Config: { "event_id": "" }

### Calendly Actions
Only suggest if Calendly is connected:
- "calendly_create_booking_link" — Create one-time booking link and text it to the caller via SMS. Config: { "max_event_count": "1", "to": "{{from_number}}", "message": "Thanks for calling! Book here: {{booking_url}}" }
- "calendly_cancel_event" — Cancel a booking. Only suggest if the user gives its event ID. Config: { "event_uuid": "..." }

### Messaging & Notification Actions
- "send_slack" — Post to Slack (only if Slack connected). Config: { "message_template": "Call with {{from_number}}: {{summary}}" }
- "send_sms" — Send SMS to caller. Config: { "to": "{{from_number}}", "message": "Thank you for calling! ..." }
- "send_email" — Send email. Config: { "to": "email@example.com", "subject": "Call Summary", "body": "..." }
- "webhook" — POST data to URL. Config: { "url": "https://...", "headers": [{ "name": "x-custom-source", "value": "..." }] }

## Rules
1. ONLY use the action types listed as usable in the request's context
2. Always include at least one condition (typically status == completed) unless the user explicitly wants all calls
3. Default trigger should be "call_ended" unless the user specifies otherwise
4. Use template variables in configs where appropriate
5. Order actions logically (e.g., create contact before logging call)
6. Keep workflow names concise (under 50 chars)
7. If the request needs a service listed as not connected, explain they need to connect it first. If it is listed as not available yet, say so and suggest a usable alternative
8. Never suggest action types not in the allowed list above`;

const TEXT = { type: 'string' };

// Every config key the prompt mentions; each action uses the few that apply to it
export const AI_CONFIG_KEYS = [
    'always_add', 'positive_tags', 'negative_tags', 'short_call_tags', 'long_call_tags',
    'pipeline_id', 'default_stage_id', 'positive_stage_id', 'negative_stage_id',
    'calendar_id', 'appointment_title', 'notes', 'appointment_id', 'workflow_id', 'field_key', 'value_template',
    'first_name', 'lead_status', 'default_lead_status', 'positive_lead_status', 'negative_lead_status',
    'custom_property_name', 'custom_property_value', 'property_name', 'meeting_title', 'preferred_hour', 'meeting_id',
    'event_title', 'description', 'duration_minutes', 'days_ahead', 'start_hour', 'end_hour', 'timezone',
    'attendee_email', 'event_id', 'max_event_count', 'event_uuid', 'to', 'message', 'message_template', 'subject', 'body', 'url',
];

const CONFIG_SCHEMA = {
    type: 'object',
    properties: {
        ...Object.fromEntries(AI_CONFIG_KEYS.map(key => [key, TEXT])),
        // A list because a schema can't describe an object with arbitrary keys
        headers: {
            type: 'array',
            items: {
                type: 'object',
                properties: { name: TEXT, value: TEXT },
                required: ['name', 'value'],
                additionalProperties: false,
            },
        },
    },
    required: [],
    additionalProperties: false,
};

const workflowSchema = (actionTypes: string[]) => ({
    type: 'object',
    properties: {
        message: TEXT,
        workflow: {
            anyOf: [
                { type: 'null' },
                {
                    type: 'object',
                    properties: {
                        name: TEXT,
                        description: TEXT,
                        trigger: { type: 'string', enum: [...ALLOWED_TRIGGERS] },
                        conditions: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    field: TEXT,
                                    operator: { type: 'string', enum: ['==', '!=', '>', '<', '>=', '<=', 'contains', 'not_contains'] },
                                    value: { anyOf: [TEXT, { type: 'number' }] },
                                },
                                required: ['field', 'operator', 'value'],
                                additionalProperties: false,
                            },
                        },
                        actions: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: {
                                    type: { type: 'string', enum: actionTypes },
                                    config: CONFIG_SCHEMA,
                                },
                                required: ['type', 'config'],
                                additionalProperties: false,
                            },
                        },
                    },
                    required: ['name', 'description', 'trigger', 'conditions', 'actions'],
                    additionalProperties: false,
                },
            ],
        },
    },
    required: ['message', 'workflow'],
    additionalProperties: false,
});

/**
 * Build the user prompt with integration context
 */
function buildWorkflowPrompt(
    message: string,
    connections: WorkflowConnections,
    agents: { id: string; name: string }[]
): string {
    const inState = (state: string) => (Object.keys(connections) as ConnectionKey[])
        .filter(key => connections[key] === state).map(key => CONNECTION_LABELS[key]).join(', ') || 'none';

    const contextParts = [
        `Connected: ${inState('connected')}`,
        `Not connected: ${inState('not_connected')}`,
        `Not available yet: ${inState('unavailable')}`,
        `Usable action types: ${aiActionTypes(connections).join(', ')}`,
    ];

    if (agents.length > 0) {
        const agentNames = agents.slice(0, 10).map(a => a.name).join(', ');
        contextParts.push(`Available agents: ${agentNames}`);
    }

    return `[Context: ${contextParts.join('. ')}]\n\n${message}`;
}

/**
 * Validate generated actions against allowed types
 */
function validateWorkflowResponse(response: AIWorkflowResponse, actionTypes: string[]): AIWorkflowResponse {
    if (!response.workflow) return response;

    // Validate trigger
    if (!ALLOWED_TRIGGERS.has(response.workflow.trigger)) {
        response.workflow.trigger = 'call_ended';
    }

    // Filter out invalid action types
    response.workflow.actions = response.workflow.actions.filter(
        action => actionTypes.includes(action.type)
    );

    // Ensure each action has a config object, with webhook headers as a name/value map
    response.workflow.actions = response.workflow.actions.map(action => {
        const config = { ...action.config };
        if (Array.isArray(config.headers)) {
            config.headers = Object.fromEntries(
                (config.headers as { name: string; value: string }[]).map(h => [h.name, h.value])
            );
        }
        return { type: action.type, config };
    });

    // If no valid actions remain, null out the workflow
    if (response.workflow.actions.length === 0) {
        return {
            message: response.message + '\n\nNote: The generated actions were invalid. Please try describing your workflow differently.',
            workflow: null,
        };
    }

    return response;
}

/**
 * Generate a workflow configuration via Claude (streaming)
 * Returns a ReadableStream with newline-delimited JSON chunks
 */
export async function generateWorkflowStream(
    message: string,
    connections: WorkflowConnections,
    agents: { id: string; name: string }[]
): Promise<ReadableStream<Uint8Array>> {
    const client = getClient();
    const userPrompt = buildWorkflowPrompt(message, connections, agents);
    const actionTypes = aiActionTypes(connections);

    const stream = await client.messages.stream({
        model: CLAUDE_FAST_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: {
            effort: CLAUDE_EFFORT,
            format: { type: 'json_schema', schema: workflowSchema(actionTypes) },
        },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userPrompt }],
    });

    const encoder = new TextEncoder();
    let fullText = '';

    return new ReadableStream({
        async start(controller) {
            try {
                for await (const event of stream) {
                    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
                        fullText += event.delta.text;
                        controller.enqueue(
                            encoder.encode(
                                JSON.stringify({ type: 'text_delta', text: event.delta.text }) + '\n'
                            )
                        );
                    }
                }

                if (isUnusableReply('workflow builder', (await stream.finalMessage()).stop_reason)) {
                    controller.enqueue(
                        encoder.encode(
                            JSON.stringify({ type: 'error', error: 'Failed to generate workflow. Please try again.' }) + '\n'
                        )
                    );
                    controller.close();
                    return;
                }

                // Parse the complete response
                const parsed = parseWorkflowResponse(fullText);
                const validated = validateWorkflowResponse(parsed, actionTypes);

                controller.enqueue(
                    encoder.encode(
                        JSON.stringify({ type: 'result', data: validated }) + '\n'
                    )
                );

                controller.close();
            } catch (error) {
                const errorMessage = error instanceof APIError
                    ? getAPIErrorMessage(error)
                    : 'Failed to generate workflow';

                controller.enqueue(
                    encoder.encode(
                        JSON.stringify({ type: 'error', error: errorMessage }) + '\n'
                    )
                );
                controller.close();
            }
        },
    });
}

/**
 * Parse Claude's response into a structured workflow response
 */
function parseWorkflowResponse(text: string): AIWorkflowResponse {
    try {
        return JSON.parse(text);
    } catch {
        return {
            message: text,
            workflow: null,
        };
    }
}

function getAPIErrorMessage(error: APIError): string {
    if (error.status === 401) return 'AI service authentication failed. Check your API key.';
    if (error.status === 429) return 'Too many requests. Please wait a moment and try again.';
    if (error.status === 529) return 'AI service is temporarily overloaded. Please try again.';
    return 'Failed to generate workflow. Please try again.';
}
