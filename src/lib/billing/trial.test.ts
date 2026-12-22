import { describe, it, expect } from 'vitest';
import { getTrialStatus, trialHeadline } from './trial';

const now = new Date('2026-12-22T12:00:00Z');
const trial = (end: string | null, extra = {}) =>
    getTrialStatus({ subscription_status: 'trialing', subscription_current_period_end: end, ...extra }, now);

describe('getTrialStatus', () => {
    it('counts the days left, rounded up', () => {
        expect(trial('2026-12-29T12:00:00Z')?.daysLeft).toBe(7);
        expect(trial('2026-12-24T13:00:00Z')?.daysLeft).toBe(3);
        expect(trial('2026-12-22T13:00:00Z')?.daysLeft).toBe(1);
    });

    it('reports an ended trial as 0 days, not a negative number', () => {
        expect(trial('2026-08-03T00:00:00Z')?.daysLeft).toBe(0);
    });

    it('is null for paying, beta and undated accounts', () => {
        expect(trial('2026-12-29T12:00:00Z', { subscription_id: 'sub_1' })).toBeNull();
        expect(trial('2026-12-29T12:00:00Z', { is_beta: true })).toBeNull();
        expect(trial('2026-12-29T12:00:00Z', { subscription_status: 'active' })).toBeNull();
        expect(trial(null)).toBeNull();
        expect(trial('nonsense')).toBeNull();
    });
});

describe('trialHeadline', () => {
    it('reads naturally for many, one and no days', () => {
        expect(trialHeadline({ endsAt: '', daysLeft: 5 })).toBe('5 days left in your free trial');
        expect(trialHeadline({ endsAt: '', daysLeft: 1 })).toBe('1 day left in your free trial');
        expect(trialHeadline({ endsAt: '', daysLeft: 0 })).toBe('Your free trial has ended');
    });
});
