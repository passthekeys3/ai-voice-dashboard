import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { aiActionTypes, canOfferAction, missingConnection, type WorkflowConnections } from './connections';

const clients: { id: string; agency_id: string; integrations: unknown }[] = [];
vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: () => {
            let rows = clients;
            const q = {
                select: () => q,
                eq: (col: 'id' | 'agency_id', v: string) => { rows = rows.filter(r => r[col] === v); return q; },
                then: (done: (r: unknown) => void) => done({ data: rows }),
            };
            return q;
        },
    }),
}));
const { loadWorkflowConnections } = await import('./load-connections');

const state = (over: Partial<WorkflowConnections> = {}): WorkflowConnections => ({
    ghl: 'connected', hubspot: 'not_connected', google_calendar: 'not_connected',
    calendly: 'connected', slack: 'unavailable', sms: 'unavailable', ...over,
});

describe('which actions are offered', () => {
    it('hides actions that need something missing', () => {
        expect(canOfferAction('ghl_add_tags', state())).toBe(true);
        expect(canOfferAction('hubspot_log_call', state())).toBe(false);
        expect(canOfferAction('send_sms', state())).toBe(false);
        expect(canOfferAction('send_email', state())).toBe(true);
        expect(canOfferAction('webhook', state())).toBe(true);
    });

    it('needs texting as well as Calendly to text a booking link', () => {
        expect(missingConnection(['calendly_create_booking_link'], state())).toEqual({ label: 'Text messaging', state: 'unavailable' });
        expect(canOfferAction('calendly_create_booking_link', state({ sms: 'connected' }))).toBe(true);
    });

    it('offers Slack with a typed webhook URL, but not to the AI builder', () => {
        expect(canOfferAction('send_slack', state())).toBe(true);
        expect(aiActionTypes(state())).not.toContain('send_slack');
        expect(aiActionTypes(state({ slack: 'connected' }))).toContain('send_slack');
    });

    it('stops offering availability checks that do nothing', () => {
        expect(canOfferAction('gcal_check_availability', state({ google_calendar: 'connected' }))).toBe(false);
        expect(canOfferAction('calendly_check_availability', state())).toBe(false);
    });
});

describe('loadWorkflowConnections', () => {
    beforeEach(() => {
        for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER', 'HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET']) vi.stubEnv(k, '');
        clients.splice(0, clients.length,
            { id: 'c1', agency_id: 'a1', integrations: { hubspot: { enabled: true } } },
            { id: 'c2', agency_id: 'a1', integrations: null },
            { id: 'c3', agency_id: 'a2', integrations: { slack: { enabled: true } } });
    });
    afterEach(() => { vi.unstubAllEnvs(); });

    it('counts the agency’s and its clients’ connections, never another agency’s', async () => {
        const c = await loadWorkflowConnections('a1', { ghl: { enabled: true } });
        expect(c.ghl).toBe('connected');
        expect(c.hubspot).toBe('connected');
        expect(c.slack).not.toBe('connected');
    });

    it('looks at one client when the workflow is for one client', async () => {
        expect((await loadWorkflowConnections('a1', null, 'c1')).hubspot).toBe('connected');
        expect((await loadWorkflowConnections('a1', null, 'c2')).hubspot).toBe('unavailable');
    });

    it('needs all three Twilio settings for texting', async () => {
        vi.stubEnv('TWILIO_ACCOUNT_SID', 'x');
        expect((await loadWorkflowConnections('a1', null)).sms).toBe('unavailable');
        vi.stubEnv('TWILIO_AUTH_TOKEN', 'x'); vi.stubEnv('TWILIO_PHONE_NUMBER', 'x');
        expect((await loadWorkflowConnections('a1', null)).sms).toBe('connected');
    });
});
