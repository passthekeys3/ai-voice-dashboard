import type { WorkflowActionType } from '@/types/database';

/** Short action names for badges; a new action type without one fails to compile. */
export const actionTypeLabels: Record<WorkflowActionType, string> = {
    webhook: 'Webhook',
    // GHL
    ghl_log_call: 'Log to GHL',
    ghl_create_contact: 'Create GHL Contact',
    ghl_upsert_contact: 'Upsert GHL Contact',
    ghl_add_tags: 'Auto-Tag (GHL)',
    ghl_add_call_note: 'Call Note (GHL)',
    ghl_update_pipeline: 'Pipeline (GHL)',
    ghl_lead_score: 'Lead Score (GHL)',
    ghl_book_appointment: 'Book Appt (GHL)',
    ghl_cancel_appointment: 'Cancel Appt (GHL)',
    ghl_trigger_workflow: 'Trigger Workflow (GHL)',
    ghl_update_contact_field: 'Update Field (GHL)',
    // HubSpot
    hubspot_log_call: 'Log to HubSpot',
    hubspot_create_contact: 'Create HS Contact',
    hubspot_update_contact: 'Update HS Contact',
    hubspot_upsert_contact: 'Upsert HS Contact',
    hubspot_add_tags: 'Auto-Tag (HS)',
    hubspot_add_call_note: 'Call Note (HS)',
    hubspot_update_pipeline: 'Pipeline (HS)',
    hubspot_lead_score: 'Lead Score (HS)',
    hubspot_book_appointment: 'Book Appt (HS)',
    hubspot_cancel_appointment: 'Cancel Appt (HS)',
    hubspot_trigger_workflow: 'Trigger Workflow (HS)',
    hubspot_update_contact_field: 'Update Field (HS)',
    // Google Calendar
    gcal_book_event: 'Book Event (GCal)',
    gcal_cancel_event: 'Cancel Event (GCal)',
    gcal_check_availability: 'Availability (GCal)',
    // Calendly
    calendly_check_availability: 'Availability (Calendly)',
    calendly_create_booking_link: 'Booking Link (Calendly)',
    calendly_cancel_event: 'Cancel Event (Calendly)',
    // Messaging
    send_sms: 'Send SMS',
    send_email: 'Send Email',
    send_slack: 'Slack Message',
};

/** Label for a stored action; old rows may hold a type that no longer exists. */
export function actionTypeLabel(type: string): string {
    if (Object.hasOwn(actionTypeLabels, type)) return actionTypeLabels[type as WorkflowActionType];
    const words = type.replace(/_/g, ' ').trim();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Unknown action';
}
