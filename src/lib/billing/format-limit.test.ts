import { describe, it, expect } from 'vitest';
import { maxAgentsDisplay } from './format-limit';
import { getTierConfig } from './tiers';

describe('maxAgentsDisplay', () => {
    it('shows a real unlimited tier as unlimited after a JSON round trip', () => {
        const limits = JSON.parse(JSON.stringify(getTierConfig('starter')!.limits));
        expect(limits.maxAgents).toBeNull();
        expect(maxAgentsDisplay(limits.maxAgents)).toEqual({ value: '∞', label: 'Unlimited Agents' });
    });

    it('shows Infinity and numbers', () => {
        expect(maxAgentsDisplay(Infinity)).toEqual({ value: '∞', label: 'Unlimited Agents' });
        expect(maxAgentsDisplay(5)).toEqual({ value: '5', label: 'Max Agents' });
    });
});
