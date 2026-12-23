/**
 * GHL Integration — barrel export.
 *
 * All existing `import { ... } from '@/lib/integrations/ghl'` continue
 * to work without changes. Internally, the code is split into:
 *   - ghl/auth.ts     — OAuth token management
 *   - ghl/connection.ts — Stored connection → usable credentials
 *   - ghl/contacts.ts — Contact CRUD, tags, notes, workflows
 *   - ghl/calendar.ts — Calendar, appointments, booking
 *   - ghl/pipeline.ts — Pipeline/opportunity management
 *   - ghl/shared.ts   — Constants, types, fetch helper
 */

export { ghlConfigFor } from './connection';

// Contacts
export {
    searchContactByPhone,
    createContact,
    saveCaller,
    upsertContact,
    updateContactTags,
    updateContactCustomField,
    addCallNoteToContact,
    triggerContactWorkflow,
    logCallToGHL,
} from './contacts';

// Calendar & Appointments
export {
    getCalendars,
    getCalendarDurationMinutes,
    calendarDurationMinutes,
    getCalendarFreeSlots,
    createAppointment,
    cancelAppointment,
    bookNextAvailableAppointment,
} from './calendar';

// Pipeline
export { updateContactPipeline } from './pipeline';

// Types
export type { GHLConfig } from './shared';
// Scoring utilities (re-exported from shared integration utilities)
export { calculateAutoTags, calculateLeadScore } from '../shared';
