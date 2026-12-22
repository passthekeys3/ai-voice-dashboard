import { describe, it, expect } from 'vitest';
import { planPhoneUpserts, type PhoneNumberUpsertRow } from './upsert';

const row = (external_id: string, phone_number: string): PhoneNumberUpsertRow => ({
    agency_id: 'ag', external_id, phone_number, provider: 'vapi', status: 'active', agent_id: null, inbound_agent_id: null, updated_at: 't',
});

describe('planPhoneUpserts', () => {
    it('updates by external id, then by number, and inserts the rest once', () => {
        const plan = planPhoneUpserts(
            [row('ext1', '+1'), row('ext2', '+2'), row('ext3', '+3'), row('ext3', '+3')],
            [{ id: 'p1', external_id: 'ext1', phone_number: '+9' }, { id: 'p2', external_id: null, phone_number: '+2' }],
        );
        expect(plan.updates.map((u) => [u.id, u.row.external_id])).toEqual([['p1', 'ext1'], ['p2', 'ext2']]);
        expect(plan.inserts.map((r) => r.external_id)).toEqual(['ext3']);
    });
});
