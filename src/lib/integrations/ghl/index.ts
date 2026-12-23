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

// Auth
export { getValidAccessToken } from './auth';
export { ghlConfigFor } from './connection';

// Contacts
export {
    searchContactByPhone,
    createContact,
    saveCaller,
    updateContact,
    upsertContact,
    updateContactTags,
    updateContactCustomField,
    addNoteToContact,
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
    updateAppointment,
    cancelAppointment,
    getAppointment,
    bookNextAvailableAppointment,
} from './calendar';

// Pipeline
export {
    getPipelines,
    updateContactPipeline,
} from './pipeline';

// Types
export type { GHLConfig, GHLContact } from './shared';
export type { GHLCalendar, GHLAppointment } from './calendar';

// Scoring utilities (re-exported from shared integration utilities)
export { calculateAutoTags, calculateLeadScore } from '../shared';
