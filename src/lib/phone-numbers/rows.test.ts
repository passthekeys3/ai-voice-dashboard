import { describe, it, expect } from 'vitest';
import { retellPhoneRow, vapiPhoneRow, blandPhoneRow } from './rows';

const agentIds = new Map([['ext_in', 'in'], ['ext_out', 'out']]);

describe('retellPhoneRow', () => {
    it('maps inbound and outbound from the weighted agent lists', () => {
        const row = retellPhoneRow('ag', {
            phone_number: '+1',
            inbound_agents: [{ agent_id: 'ext_in' }],
            outbound_agents: [{ agent_id: 'ext_out' }],
        }, agentIds);
        expect(row).toMatchObject({ agent_id: 'in', inbound_agent_id: 'in', outbound_agent_id: 'out' });
    });

    it('falls back to the deprecated single-agent fields', () => {
        const row = retellPhoneRow('ag', {
            phone_number: '+1', inbound_agent_id: 'ext_in', outbound_agent_id: 'ext_out',
        }, agentIds);
        expect(row).toMatchObject({ agent_id: 'in', inbound_agent_id: 'in', outbound_agent_id: 'out' });
    });

    it('maps an unknown or missing agent to null', () => {
        const row = retellPhoneRow('ag', { phone_number: '+1', inbound_agent_id: 'nope' }, agentIds);
        expect(row).toMatchObject({ agent_id: null, inbound_agent_id: null, outbound_agent_id: null });
    });
});

describe('vapiPhoneRow and blandPhoneRow', () => {
    it('set the inbound agent and leave outbound_agent_id alone', () => {
        const vapi = vapiPhoneRow('ag', {
            id: 'p', orgId: 'o', number: '+1', provider: 'twilio', assistantId: 'ext_in', createdAt: 't', updatedAt: 't',
        }, agentIds);
        const bland = blandPhoneRow('ag', { phone_number: '+2', pathway_id: 'ext_in' }, agentIds);
        for (const row of [vapi, bland]) {
            expect(row).toMatchObject({ agent_id: 'in', inbound_agent_id: 'in' });
            expect(row).not.toHaveProperty('outbound_agent_id');
        }
    });
});
