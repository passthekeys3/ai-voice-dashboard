import { describe, it, expect } from 'vitest';
import { pickFromNumber, callerIdForProvider, type PhoneNumberRow } from './from-number';

const AGENT = 'agent-1';
const rows: PhoneNumberRow[] = [
    { id: 'n1', phone_number: '+14155550001', external_id: 'ext-1', provider: 'retell', status: 'active', agent_id: AGENT },
    { id: 'n2', phone_number: '+14155550002', external_id: 'ext-2', provider: 'retell', status: 'active', outbound_agent_id: AGENT },
    { id: 'n3', phone_number: '+14155550003', external_id: 'ext-3', provider: 'retell', status: 'released', outbound_agent_id: AGENT },
    { id: 'n4', phone_number: '+14155550004', external_id: 'ext-4', provider: 'retell', status: 'active' },
];

describe('pickFromNumber', () => {
    it('prefers the picked number when it is active', () => {
        expect(pickFromNumber(rows, AGENT, 'n4')?.id).toBe('n4');
    });
    it('ignores a picked number that is released', () => {
        expect(pickFromNumber(rows, AGENT, 'n3')?.id).toBe('n2');
    });
    it('falls back to the outbound number, then any assigned number', () => {
        expect(pickFromNumber(rows, AGENT)?.id).toBe('n2');
        expect(pickFromNumber(rows.filter((r) => r.id !== 'n2'), AGENT)?.id).toBe('n1');
    });
    it('returns nothing when the agent has no number', () => {
        expect(pickFromNumber(rows, 'other-agent')).toBeUndefined();
    });
});

describe('callerIdForProvider', () => {
    it('uses the phone number ID for Vapi and the E.164 number otherwise', () => {
        expect(callerIdForProvider(rows[0], 'vapi')).toBe('ext-1');
        expect(callerIdForProvider(rows[0], 'retell')).toBe('+14155550001');
        expect(callerIdForProvider(rows[0], 'bland')).toBe('+14155550001');
    });
});
