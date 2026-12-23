/**
 * HubSpot action handlers
 */

import {
    addCallNoteToContact,
    bookNextAvailableMeeting,
    cancelMeeting,
    createContact,
    logCallToHubSpot,
    searchContactByPhone,
    triggerWorkflow,
    updateContact,
    updateContactPipeline,
    updateContactProperty,
    updateContactTags,
    upsertContact,
} from '@/lib/integrations/hubspot';
import { resolveTemplate, safeParseInt } from '../executor';
import { crmSteps, defaultNotes, defaultTitle, failed, feeling, moveToStage, noteOptions, scoreForCall, tagsForCall, tagsForContact } from './crm';
import type { HubspotConfig } from './types';

const { withCrm, withPhone, withContact } = crmSteps(
    'HubSpot',
    (crm: HubspotConfig) => !!crm.accessToken,
    (crm, phone) => searchContactByPhone(crm, phone),
);

export const handleHubspotLogCall = withPhone(({ crm, phone, call }) =>
    logCallToHubSpot(crm, {
        phoneNumber: phone,
        direction: call.direction as 'inbound' | 'outbound',
        durationSeconds: call.duration_seconds,
        summary: call.summary,
        transcript: call.transcript,
        recordingUrl: call.recording_url,
        sentiment: call.sentiment,
        agentName: call.agent_name,
        startedAt: call.started_at || new Date().toISOString(),
    }));

export const handleHubspotCreateContact = withPhone(async ({ crm, phone, settings, call }) => {
    if (await searchContactByPhone(crm, phone)) return { success: true };

    const contact = await createContact(crm, {
        phone,
        firstName: resolveTemplate(settings.first_name || '', call) || 'Unknown',
        leadStatus: settings.lead_status || 'NEW',
    });
    return contact ? { success: true } : failed('Failed to create contact');
});

export const handleHubspotUpdateContact = withContact(async ({ crm, contact, settings, call }) => {
    const properties: Record<string, string> = {};

    const mood = feeling(call);
    const leadStatus = (mood && settings[`${mood}_lead_status`]) || settings.default_lead_status;
    if (leadStatus) properties.hs_lead_status = leadStatus;

    if (settings.custom_property_name && settings.custom_property_value) {
        properties[settings.custom_property_name] = resolveTemplate(settings.custom_property_value, call);
    }

    return Object.keys(properties).length > 0 ? updateContact(crm, contact.id, properties) : { success: true };
});

export const handleHubspotAddTags = withContact(({ crm, contact, settings, call }) =>
    updateContactTags(crm, contact.id, tagsForCall(settings, call)));

export const handleHubspotUpdatePipeline = withContact(({ crm, contact, settings, call }) =>
    moveToStage(settings, call, (pipelineId, stageId, name) => updateContactPipeline(crm, contact.id, pipelineId, stageId, name)));

export const handleHubspotLeadScore = withContact(({ crm, contact, settings, call }) =>
    updateContactProperty(crm, contact.id, settings.property_name || 'ai_lead_score', String(scoreForCall(settings, call))));

export const handleHubspotBookAppointment = withPhone(({ crm, phone, settings, call }) => {
    // HubSpot doesn't have a free-slots API, so we create a meeting
    // at a configured time offset from now
    const startTime = new Date();
    startTime.setDate(startTime.getDate() + safeParseInt(settings.days_ahead, 1));
    startTime.setHours(safeParseInt(settings.preferred_hour, 10), 0, 0, 0);

    const endTime = new Date(startTime);
    endTime.setMinutes(endTime.getMinutes() + safeParseInt(settings.duration_minutes, 30));

    return bookNextAvailableMeeting(crm, {
        phoneNumber: phone,
        title: resolveTemplate(settings.meeting_title || '', call) || defaultTitle(call),
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
        description: resolveTemplate(settings.description || '', call) || defaultNotes(call),
        timezone: settings.timezone,
    });
});

export const handleHubspotCancelAppointment = withCrm(async ({ crm, settings, call }) => {
    const meetingId = resolveTemplate(settings.meeting_id || '', call) || (call.metadata?.meeting_id as string);
    return meetingId ? cancelMeeting(crm, meetingId) : failed('No meeting ID available to cancel');
});

export const handleHubspotUpsertContact = withPhone(({ crm, phone, settings, call }) =>
    upsertContact(crm, phone, {
        firstName: resolveTemplate(settings.first_name || '', call) || undefined,
        tags: tagsForContact(settings, call),
    }));

export const handleHubspotAddCallNote = withContact(({ crm, contact, settings, call }) =>
    addCallNoteToContact(crm, contact.id, {
        direction: call.direction,
        duration_seconds: call.duration_seconds,
        agent_name: call.agent_name,
        summary: call.summary,
        transcript: call.transcript,
        recording_url: call.recording_url,
        sentiment: call.sentiment,
    }, noteOptions(settings)));

export const handleHubspotTriggerWorkflow = withContact(async ({ crm, contact, settings }) =>
    settings.workflow_id
        ? triggerWorkflow(crm, contact.id, settings.workflow_id)
        : failed('HubSpot Workflow ID not configured'));

export const handleHubspotUpdateContactField = withContact(async ({ crm, contact, settings, call }) =>
    settings.property_name
        ? updateContactProperty(crm, contact.id, settings.property_name, resolveTemplate(settings.value_template || '', call))
        : failed('Property name not configured'));
