import { describe, it, expect } from 'vitest';
import { getSetupChecklist } from './checklist';

const empty = { hasProviderKey: false, agentCount: 0, clientCount: 0, clientUserCount: 0, callCount: 0 };

describe('getSetupChecklist', () => {
    it('returns five ordered steps, none done, for a brand new agency', () => {
        const c = getSetupChecklist(empty);
        expect(c.steps.map((s) => s.id)).toEqual(['agent', 'provider', 'client', 'invite', 'call']);
        expect(c.completedCount).toBe(0);
        expect(c.allDone).toBe(false);
        for (const s of c.steps) {
            expect(s.title).toBeTruthy();
            expect(s.description).toBeTruthy();
            expect(s.href.startsWith('/')).toBe(true);
        }
    });

    it('marks steps done from their own counts', () => {
        const c = getSetupChecklist({ ...empty, hasProviderKey: true, agentCount: 2 });
        expect(c.steps.filter((s) => s.done).map((s) => s.id)).toEqual(['agent', 'provider']);
        expect(c.completedCount).toBe(2);
    });

    it('is allDone only when every step is done', () => {
        const c = getSetupChecklist({ hasProviderKey: true, agentCount: 1, clientCount: 1, clientUserCount: 1, callCount: 1 });
        expect(c.completedCount).toBe(5);
        expect(c.allDone).toBe(true);
    });

    it('links the invite step to the first client page when known', () => {
        const withId = getSetupChecklist({ ...empty, clientCount: 1, firstClientId: 'abc' });
        expect(withId.steps.find((s) => s.id === 'invite')?.href).toBe('/clients/abc');
        const without = getSetupChecklist(empty);
        expect(without.steps.find((s) => s.id === 'invite')?.href).toBe('/clients');
    });

    it('counts the provider step as done when agents exist without an agency key', () => {
        const c = getSetupChecklist({ ...empty, agentCount: 3 });
        expect(c.steps.find((s) => s.id === 'provider')?.done).toBe(true);
    });
});
