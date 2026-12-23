'use client';

/**
 * ActionConfigFields — renders config form fields for each workflow action type.
 *
 * Architecture: Each action type declares its fields as data (FieldDefinition[]).
 * A single generic renderer turns those definitions into form elements.
 * This replaces 1,300 lines of 33 near-identical conditional JSX blocks.
 *
 * To add a new action type:
 *   1. Add the type to ActionTypeRegistry.ts
 *   2. Add a field definition entry to ACTION_FIELD_DEFINITIONS below
 *   3. Add the executor handler in lib/workflows/actions/
 */

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Webhook } from 'lucide-react';
import { CALL_SOURCE } from '@/lib/integrations/contact-source';
import type { WorkflowAction } from '@/types';

// ── Types ────────────────────────────────────────────────

interface ActionConfigFieldsProps {
    action: WorkflowAction & { _key: string };
    index: number;
    updateActionConfig: (index: number, key: string, value: string) => void;
}

/** Describes a single form field in an action's config panel */
interface FieldDefinition {
    /** Config key stored in action.config (e.g., 'url', 'tags', 'message') */
    key: string;
    /** Label displayed above the field */
    label: string;
    /** 'input' = single-line, 'textarea' = multi-line, 'switch' = boolean toggle */
    type: 'input' | 'textarea' | 'switch';
    /** Placeholder text for input/textarea fields */
    placeholder?: string;
    /** Help text displayed below the field */
    help?: string;
    /** Default value if config key is empty */
    defaultValue?: string;
    /** Number of rows for textarea fields (default: 3) */
    rows?: number;
    /** Whether to show the webhook icon (only for URL fields) */
    icon?: 'webhook';
}

// ── Shared help text (reused across multiple action types) ─

const TEMPLATE_VARS = '{{from_number}}, {{to_number}}, {{agent_name}}, {{summary}}, {{sentiment}}, {{duration_minutes}}, {{recording_url}}, {{extracted.<field>}}';
const TEMPLATE_VARS_HELP = `Variables: ${TEMPLATE_VARS}`;

// ── Field definitions per action type ────────────────────
// Each action type maps to an array of fields to render.
// Order matters — fields render top to bottom.
// Every key here must be one the action's handler reads (action-fields.test.ts checks).

const TAG_FIELDS: FieldDefinition[] = [
    { key: 'always_add', label: 'Tags for every call (comma-separated)', type: 'input', placeholder: 'ai-call, inbound' },
    { key: 'positive_tags', label: 'Tags for positive calls', type: 'input', placeholder: 'interested, follow-up' },
    { key: 'negative_tags', label: 'Tags for negative calls', type: 'input', placeholder: 'needs-review' },
    { key: 'short_call_tags', label: 'Tags for calls of 30 seconds or less', type: 'input', placeholder: 'short-call' },
    { key: 'long_call_tags', label: 'Tags for calls of 5 minutes or more', type: 'input', placeholder: 'engaged' },
];

const SCORE_FIELDS: FieldDefinition[] = [
    { key: 'base_score', label: 'Starting score', type: 'input', placeholder: '50', help: 'Every call starts here. The amounts below are added; use a minus sign to subtract.' },
    { key: 'positive_sentiment_score', label: 'Positive call', type: 'input', placeholder: '25' },
    { key: 'negative_sentiment_score', label: 'Negative call', type: 'input', placeholder: '-15' },
    { key: 'long_call_score', label: 'Call of 3 minutes or more', type: 'input', placeholder: '20' },
    { key: 'short_call_score', label: 'Call of 30 seconds or less', type: 'input', placeholder: '-10' },
];

const NOTE_FIELDS: FieldDefinition[] = [
    { key: 'include_transcript', label: 'Include the transcript', type: 'switch', defaultValue: 'true' },
    { key: 'max_transcript_length', label: 'Longest transcript to include (characters)', type: 'input', placeholder: '5000' },
];

const stageFields = (example: string): FieldDefinition[] => [
    { key: 'default_stage_id', label: 'Stage ID', type: 'input', placeholder: example, help: 'Used unless a stage below applies.' },
    { key: 'positive_stage_id', label: 'Stage ID for positive calls', type: 'input', placeholder: 'Optional' },
    { key: 'negative_stage_id', label: 'Stage ID for negative calls', type: 'input', placeholder: 'Optional' },
];

export const ACTION_FIELD_DEFINITIONS: Record<string, FieldDefinition[]> = {
    // ── Webhook ──────────────────────────────────────────
    webhook: [
        { key: 'url', label: 'Webhook URL *', type: 'input', placeholder: 'https://hooks.zapier.com/...', help: "We'll POST call data (transcript, summary, recording, etc.) to this URL", icon: 'webhook' },
    ],

    // ── GoHighLevel ──────────────────────────────────────
    ghl_log_call: [],
    ghl_create_contact: [
        { key: 'tags', label: 'Tags (comma-separated)', type: 'input', placeholder: 'ai-call, inbound, lead', help: 'Tags to apply when creating the contact' },
    ],
    ghl_upsert_contact: [
        { key: 'default_tags', label: 'Tags (comma-separated)', type: 'input', placeholder: 'ai-call, inbound', help: 'Inbound and sentiment tags are added automatically.' },
        { key: 'source', label: 'Contact Source', type: 'input', placeholder: CALL_SOURCE, help: 'Source for new contacts' },
        { key: 'custom_field_key', label: 'Custom Field Key', type: 'input', placeholder: 'ai_call_summary', help: 'Optional: also save something from the call to this field.' },
        { key: 'custom_field_value', label: 'Custom Field Value', type: 'input', placeholder: '{{summary}}', help: `Leave empty to save the call summary. ${TEMPLATE_VARS_HELP}` },
    ],
    ghl_add_tags: TAG_FIELDS,
    ghl_add_call_note: NOTE_FIELDS,
    ghl_update_pipeline: [
        { key: 'pipeline_id', label: 'Pipeline ID *', type: 'input', placeholder: 'pipeline_abc123' },
        ...stageFields('stage_xyz789'),
    ],
    ghl_lead_score: [
        { key: 'custom_field_key', label: 'Custom Field for Score', type: 'input', placeholder: 'lead_score', help: 'GHL custom field to store the score in' },
        ...SCORE_FIELDS,
    ],
    ghl_book_appointment: [
        { key: 'calendar_id', label: 'Calendar ID *', type: 'input', placeholder: 'cal_abc123', help: 'GHL calendar ID (from Calendar settings). Books its next open time.' },
        { key: 'appointment_title', label: 'Appointment Title', type: 'input', placeholder: 'Follow-up from AI call', help: TEMPLATE_VARS_HELP },
        { key: 'notes', label: 'Description', type: 'textarea', placeholder: 'Call summary: {{summary}}', rows: 3, help: TEMPLATE_VARS_HELP },
        { key: 'duration_minutes', label: 'Duration (minutes)', type: 'input', placeholder: '30', help: "Leave empty to use the calendar's own length" },
        { key: 'days_ahead', label: 'Days Ahead to Search', type: 'input', placeholder: '7' },
    ],
    ghl_cancel_appointment: [
        { key: 'appointment_id', label: 'Appointment ID', type: 'input', placeholder: '{{extracted.appointment_id}}', help: 'Leave empty to use the appointment_id sent when the call was started through the API.' },
    ],
    ghl_trigger_workflow: [
        { key: 'workflow_id', label: 'GHL Workflow ID *', type: 'input', placeholder: 'workflow_abc123', help: 'The GHL workflow to trigger (found in Automations)' },
    ],
    ghl_update_contact_field: [
        { key: 'field_key', label: 'Custom Field Key *', type: 'input', placeholder: 'ai_call_summary', help: 'The GHL custom field key to update' },
        { key: 'value_template', label: 'Field Value *', type: 'input', placeholder: '{{summary}}', help: TEMPLATE_VARS_HELP },
    ],

    // ── HubSpot ──────────────────────────────────────────
    hubspot_log_call: [],
    hubspot_create_contact: [
        { key: 'first_name', label: 'First Name', type: 'input', placeholder: '{{extracted.caller_name}}', help: `Saved as "Unknown" if empty. ${TEMPLATE_VARS_HELP}` },
        { key: 'lead_status', label: 'Lead Status', type: 'input', placeholder: 'NEW', help: 'HubSpot lead status property value' },
    ],
    hubspot_update_contact: [
        { key: 'default_lead_status', label: 'Lead Status', type: 'input', placeholder: 'CONNECTED', help: 'Used unless a status below applies.' },
        { key: 'positive_lead_status', label: 'Lead Status for positive calls', type: 'input', placeholder: 'Optional' },
        { key: 'negative_lead_status', label: 'Lead Status for negative calls', type: 'input', placeholder: 'Optional' },
        { key: 'custom_property_name', label: 'Another property to set', type: 'input', placeholder: 'ai_call_summary', help: "The property's internal name" },
        { key: 'custom_property_value', label: 'Its value', type: 'input', placeholder: '{{summary}}', help: TEMPLATE_VARS_HELP },
    ],
    hubspot_upsert_contact: [
        { key: 'first_name', label: 'First Name', type: 'input', placeholder: '{{extracted.caller_name}}', help: TEMPLATE_VARS_HELP },
        { key: 'default_tags', label: 'Tags (comma-separated)', type: 'input', placeholder: 'ai-call, inbound', help: 'Inbound and sentiment tags are added automatically.' },
    ],
    hubspot_add_tags: TAG_FIELDS,
    hubspot_add_call_note: NOTE_FIELDS,
    hubspot_update_pipeline: [
        { key: 'pipeline_id', label: 'Pipeline ID *', type: 'input', placeholder: 'default', help: "HubSpot pipeline ID (use 'default' for default pipeline)" },
        ...stageFields('qualifiedtobuy'),
    ],
    hubspot_lead_score: [
        { key: 'property_name', label: 'Score Property', type: 'input', placeholder: 'ai_lead_score', help: 'HubSpot contact property to store the score in' },
        ...SCORE_FIELDS,
    ],
    hubspot_book_appointment: [
        { key: 'meeting_title', label: 'Meeting Title', type: 'input', placeholder: 'Follow-up from AI call', help: TEMPLATE_VARS_HELP },
        { key: 'description', label: 'Description', type: 'textarea', placeholder: 'Call summary: {{summary}}', rows: 3, help: TEMPLATE_VARS_HELP },
        { key: 'duration_minutes', label: 'Duration (minutes)', type: 'input', placeholder: '30' },
        { key: 'days_ahead', label: 'Days after the call', type: 'input', placeholder: '1' },
        { key: 'preferred_hour', label: 'Hour of day (UTC, 0–23)', type: 'input', placeholder: '10', help: "HubSpot doesn't share free times, so this always books this hour." },
    ],
    hubspot_cancel_appointment: [
        { key: 'meeting_id', label: 'Meeting ID', type: 'input', placeholder: '{{extracted.meeting_id}}', help: 'Leave empty to use the meeting_id sent when the call was started through the API.' },
    ],
    hubspot_trigger_workflow: [
        { key: 'workflow_id', label: 'HubSpot Workflow ID *', type: 'input', placeholder: '12345', help: 'The numeric workflow/flow ID from HubSpot Automations' },
    ],
    hubspot_update_contact_field: [
        { key: 'property_name', label: 'Property Internal Name *', type: 'input', placeholder: 'ai_call_summary', help: 'The HubSpot contact property internal name' },
        { key: 'value_template', label: 'Property Value *', type: 'input', placeholder: '{{summary}}', help: TEMPLATE_VARS_HELP },
    ],

    // ── Google Calendar ──────────────────────────────────
    gcal_book_event: [
        { key: 'event_title', label: 'Event Title', type: 'input', placeholder: 'Follow-up: {{agent_name}} call', help: TEMPLATE_VARS_HELP },
        { key: 'description', label: 'Description', type: 'textarea', placeholder: 'Call summary: {{summary}}\nCaller: {{from_number}}', rows: 3, help: TEMPLATE_VARS_HELP },
        { key: 'duration_minutes', label: 'Duration (minutes)', type: 'input', placeholder: '30' },
        { key: 'days_ahead', label: 'Days Ahead to Search', type: 'input', placeholder: '7', help: 'How far ahead to search for free slots' },
        { key: 'start_hour', label: 'Earliest hour (0–23)', type: 'input', placeholder: '9' },
        { key: 'end_hour', label: 'Latest hour (1–24)', type: 'input', placeholder: '17' },
        { key: 'timezone', label: 'Time Zone', type: 'input', placeholder: 'America/New_York', help: 'The time zone for the hours above' },
        { key: 'attendee_email', label: 'Attendee Email', type: 'input', placeholder: '{{extracted.caller_email}}', help: 'Invites this person. Leave empty for no attendee.' },
        { key: 'calendar_id', label: 'Calendar ID', type: 'input', placeholder: 'primary', help: 'Leave empty to use the default calendar' },
    ],
    gcal_cancel_event: [
        { key: 'event_id', label: 'Event ID', type: 'input', placeholder: '{{extracted.event_id}}', help: 'Leave empty to use the gcal_event_id sent when the call was started through the API.' },
        { key: 'calendar_id', label: 'Calendar ID', type: 'input', placeholder: 'primary', help: 'Leave empty to use the default calendar' },
    ],

    // ── Communication ────────────────────────────────────
    send_sms: [
        { key: 'to', label: 'Recipient Phone Number', type: 'input', defaultValue: '{{from_number}}', placeholder: '{{from_number}} or +1234567890', help: "Use {{from_number}} to send to the caller's number" },
        { key: 'message', label: 'Message *', type: 'textarea', placeholder: "Hi! Thanks for your call with {{agent_name}}. Here's a summary: {{summary}}", rows: 3, help: TEMPLATE_VARS_HELP },
    ],
    send_email: [
        { key: 'to', label: 'Recipient Email *', type: 'input', placeholder: 'customer@example.com or {{extracted.caller_email}}', help: 'Use {{extracted.<field>}} for a field extracted from the call (needs the "After call analysis" trigger). Skipped if empty.' },
        { key: 'from_name', label: 'Sender Name', type: 'input', placeholder: 'Your company name', help: "Optional. Who the email shows as coming from, such as your client's business. Leave empty to use your company name." },
        { key: 'reply_to', label: 'Reply-To Email', type: 'input', placeholder: 'sales@youragency.com', help: 'Optional. Replies from the recipient go here.' },
        { key: 'subject', label: 'Subject *', type: 'input', placeholder: 'Call Summary from {{agent_name}}' },
        { key: 'body', label: 'Email Body (HTML supported)', type: 'textarea', placeholder: '<p>Hi,</p><p>Here is a summary of your call: {{summary}}</p>', rows: 5, help: TEMPLATE_VARS_HELP },
    ],
    send_slack: [
        { key: 'webhook_url', label: 'Slack webhook URL', type: 'input', placeholder: 'https://hooks.slack.com/services/...', help: 'An incoming webhook from your Slack workspace. Leave empty only if Slack is connected in Settings.' },
        { key: 'message_template', label: 'Message Template', type: 'textarea', placeholder: '*New call completed*\nAgent: {{agent_name}}\nDuration: {{duration_minutes}} min\nSentiment: {{sentiment}}\n\n{{summary}}', rows: 5, help: TEMPLATE_VARS_HELP },
    ],

    // ── Calendly ─────────────────────────────────────────
    calendly_check_availability: [
        { key: 'days_ahead', label: 'Days Ahead to Check', type: 'input', placeholder: '7', help: 'Up to 7 days' },
    ],
    calendly_create_booking_link: [
        { key: 'event_type_uri', label: 'Event Type URI', type: 'input', placeholder: 'https://api.calendly.com/event_types/...', help: 'Leave empty if you only have one event type' },
        { key: 'max_event_count', label: 'Max Bookings', type: 'input', placeholder: '1', help: 'Maximum number of bookings allowed on this link' },
        { key: 'to', label: 'Recipient Phone Number', type: 'input', defaultValue: '{{from_number}}', placeholder: '{{from_number}} or +1234567890', help: "The link is texted via SMS. Use {{from_number}} for the caller's number (use {{to_number}} for outbound calls)" },
        { key: 'message', label: 'SMS Message', type: 'textarea', placeholder: 'Thanks for calling! Book your appointment here: {{booking_url}}', rows: 3, help: `Leave empty for the default message. Use {{booking_url}} for the link (appended if omitted). ${TEMPLATE_VARS_HELP}` },
    ],
    calendly_cancel_event: [
        { key: 'event_uuid', label: 'Event ID', type: 'input', placeholder: 'Calendly event ID or link', help: `The booking to cancel. ${TEMPLATE_VARS_HELP}` },
        { key: 'cancel_reason', label: 'Cancellation Reason', type: 'input', placeholder: 'Cancelled via AI call' },
    ],
};

// ── Generic field renderer ───────────────────────────────

/** Renders a single form field from its definition */
function ConfigField({
    field,
    action,
    index,
    updateActionConfig,
}: {
    field: FieldDefinition;
    action: WorkflowAction;
    index: number;
    updateActionConfig: (index: number, key: string, value: string) => void;
}) {
    const fieldId = `action-${index}-${field.key}`;
    const currentValue = String(action.config[field.key] || field.defaultValue || '');

    if (field.type === 'switch') {
        return (
            <div className="flex items-center gap-2">
                <Switch
                    id={fieldId}
                    checked={currentValue === 'true'}
                    onCheckedChange={(checked: boolean) => updateActionConfig(index, field.key, String(checked))}
                />
                <Label htmlFor={fieldId}>{field.label}</Label>
            </div>
        );
    }

    const InputComponent = field.type === 'textarea' ? Textarea : Input;

    return (
        <div className="space-y-2">
            <Label htmlFor={fieldId}>{field.label}</Label>
            {field.icon === 'webhook' ? (
                <div className="flex items-center gap-2">
                    <Webhook className="h-4 w-4 text-muted-foreground" />
                    <InputComponent
                        id={fieldId}
                        value={currentValue}
                        onChange={(e) => updateActionConfig(index, field.key, e.target.value)}
                        placeholder={field.placeholder}
                        className="flex-1"
                        {...(field.type === 'textarea' ? { rows: field.rows || 3 } : {})}
                    />
                </div>
            ) : (
                <InputComponent
                    id={fieldId}
                    value={currentValue}
                    onChange={(e) => updateActionConfig(index, field.key, e.target.value)}
                    placeholder={field.placeholder}
                    {...(field.type === 'textarea' ? { rows: field.rows || 3 } : {})}
                />
            )}
            {field.help && (
                <p className="text-xs text-muted-foreground">{field.help}</p>
            )}
        </div>
    );
}

// ── Main component ───────────────────────────────────────

export function ActionConfigFields({ action, index, updateActionConfig }: ActionConfigFieldsProps) {
    const fields = ACTION_FIELD_DEFINITIONS[action.type];

    // Unknown action type — no config fields to show
    if (!fields?.length) return null;

    return (
        <div className="space-y-3">
            {fields.map((field) => (
                <ConfigField
                    key={field.key}
                    field={field}
                    action={action}
                    index={index}
                    updateActionConfig={updateActionConfig}
                />
            ))}
        </div>
    );
}
