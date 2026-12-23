/**
 * HubSpot Integration — barrel export.
 *
 * All existing `import { ... } from '@/lib/integrations/hubspot'` continue
 * to work without changes. Internally, the code is split into:
 *   - hubspot/auth.ts      — OAuth token management
 *   - hubspot/contacts.ts  — Contact CRUD, tags, notes, call logging
 *   - hubspot/pipeline.ts  — Deal pipeline management
 *   - hubspot/meetings.ts  — Meeting CRUD, booking
 *   - hubspot/workflows.ts — Workflow enrollment
 *   - hubspot/shared.ts    — Constants, types, fetch helper
 */

// Auth
export { getValidAccessToken } from './auth';

// Contacts
export {
    searchContactByPhone,
    createContact,
    updateContact,
    updateContactProperty,
    upsertContact,
    updateContactTags,
    addCallNoteToContact,
    logCallToHubSpot,
} from './contacts';

// Pipeline
export { updateContactPipeline } from './pipeline';

// Meetings
export { cancelMeeting, bookNextAvailableMeeting } from './meetings';

// Workflows
export { triggerWorkflow } from './workflows';
