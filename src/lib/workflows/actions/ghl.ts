/**
 * GoHighLevel (GHL) action handlers
 */

import {
    addCallNoteToContact,
    bookNextAvailableAppointment,
    cancelAppointment,
    createContact,
    logCallToGHL,
    searchContactByPhone,
    triggerContactWorkflow,
    updateContactCustomField,
    updateContactPipeline,
    updateContactTags,
    upsertContact,
} from '@/lib/integrations/ghl';
import { CALL_SOURCE } from '@/lib/integrations/contact-source';
import { resolveTemplate, safeParseInt } from '../executor';
import { crmSteps, defaultNotes, defaultTitle, failed, moveToStage, noteOptions, scoreForCall, tagsForCall, tagsForContact } from './crm';
import type { CallData, GhlConfig } from './types';

const { withCrm, withPhone, withContact } = crmSteps(
    'GoHighLevel',
    (crm: GhlConfig) => !!crm.apiKey,
    (crm, phone) => searchContactByPhone(crm, phone),
);

const callDetails = (call: CallData) => ({
    direction: call.direction as 'inbound' | 'outbound',
    durationSeconds: call.duration_seconds,
    summary: call.summary,
    transcript: call.transcript,
    recordingUrl: call.recording_url,
    sentiment: call.sentiment,
    agentName: call.agent_name,
});

export const handleGhlLogCall = withPhone(({ crm, phone, call }) =>
    logCallToGHL(crm, { phoneNumber: phone, ...callDetails(call) }));

export const handleGhlCreateContact = withPhone(async ({ crm, phone, settings }) => {
    if (await searchContactByPhone(crm, phone)) return { success: true };

    const contact = await createContact(crm, {
        phone,
        source: CALL_SOURCE,
        tags: settings.tags ? String(settings.tags).split(',').map(t => t.trim()) : ['ai-voice-call'],
    });
    return contact ? { success: true } : failed('Failed to create contact');
});

export const handleGhlAddTags = withContact(({ crm, contact, settings, call }) =>
    // GHL replaces the whole list, so keep the ones already there
    updateContactTags(crm, contact.id, [...new Set([...(contact.tags || []), ...tagsForCall(settings, call)])]));

export const handleGhlUpdatePipeline = withContact(({ crm, contact, settings, call }) =>
    moveToStage(settings, call, (pipelineId, stageId, name) => updateContactPipeline(crm, contact.id, pipelineId, stageId, name)));

export const handleGhlLeadScore = withContact(({ crm, contact, settings, call }) =>
    updateContactCustomField(crm, contact.id, settings.custom_field_key || 'lead_score', scoreForCall(settings, call)));

export const handleGhlBookAppointment = withPhone(async ({ crm, phone, settings, call }) => {
    if (!settings.calendar_id) return failed('Calendar ID not configured');

    return bookNextAvailableAppointment(crm, {
        phoneNumber: phone,
        calendarId: settings.calendar_id,
        title: resolveTemplate(settings.appointment_title || '', call) || defaultTitle(call),
        daysAhead: safeParseInt(settings.days_ahead, 7),
        timezone: settings.timezone,
        appointmentDurationMinutes: safeParseInt(settings.duration_minutes, 0) || undefined,
        notes: resolveTemplate(settings.notes || '', call) || defaultNotes(call),
    });
});

export const handleGhlCancelAppointment = withCrm(async ({ crm, settings, call }) => {
    const appointmentId = resolveTemplate(settings.appointment_id || '', call) || (call.metadata?.appointment_id as string);
    return appointmentId ? cancelAppointment(crm, appointmentId) : failed('No appointment ID available to cancel');
});

export const handleGhlUpsertContact = withPhone(({ crm, phone, settings, call }) =>
    upsertContact(crm, phone, {
        source: settings.source || CALL_SOURCE,
        tags: tagsForContact(settings, call),
        customFields: settings.custom_field_key ? [{
            key: settings.custom_field_key,
            value: resolveTemplate(settings.custom_field_value || '', call) || call.summary || '',
        }] : undefined,
    }));

export const handleGhlAddCallNote = withContact(({ crm, contact, settings, call }) =>
    addCallNoteToContact(crm, contact.id, callDetails(call), noteOptions(settings)));

export const handleGhlTriggerWorkflow = withContact(async ({ crm, contact, settings }) =>
    settings.workflow_id
        ? triggerContactWorkflow(crm, contact.id, settings.workflow_id)
        : failed('GHL Workflow ID not configured'));

export const handleGhlUpdateContactField = withContact(async ({ crm, contact, settings, call }) =>
    settings.field_key
        ? updateContactCustomField(crm, contact.id, settings.field_key, resolveTemplate(settings.value_template || '', call))
        : failed('Field key not configured'));
