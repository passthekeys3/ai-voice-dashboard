import { describe, it, expect, vi, beforeEach } from 'vitest';

const create = vi.fn();
vi.mock('@/lib/stripe', () => ({ getStripe: () => ({ billing: { meterEvents: { create } } }) }));

import { reportMeteredUsage } from './metered';

describe('reportMeteredUsage', () => {
    beforeEach(() => create.mockReset());

    it('rounds partial minutes up and sends a dedupe identifier', async () => {
        await reportMeteredUsage({ stripeCustomerId: 'cus_1', minutes: 2.1, timestamp: 1700000000, identifier: 'retell_call_a' });
        expect(create).toHaveBeenCalledWith({
            event_name: 'voice_minutes',
            timestamp: 1700000000,
            payload: { stripe_customer_id: 'cus_1', value: '3' },
            identifier: 'retell_call_a',
        });
    });

    it('does not report zero-minute usage', async () => {
        await reportMeteredUsage({ stripeCustomerId: 'cus_1', minutes: 0, timestamp: 1, identifier: 'x' });
        expect(create).not.toHaveBeenCalled();
    });
});
