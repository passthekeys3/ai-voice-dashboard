import { describe, it, expect } from 'vitest';
import { shouldRedirectToOnboarding, shouldShowSampleData } from './redirect';

const base = { isAdmin: true, hasProviderKey: false };

describe('shouldRedirectToOnboarding', () => {
    it('redirects an admin with no key, no agents and no skip cookie (first login)', () => {
        expect(shouldRedirectToOnboarding({ ...base, agentCount: 0, skipped: false })).toBe(true);
    });
    it('does not redirect after skipping', () => {
        expect(shouldRedirectToOnboarding({ ...base, agentCount: 0, skipped: true })).toBe(false);
    });
    it('does not redirect when agents exist, with or without the skip cookie', () => {
        expect(shouldRedirectToOnboarding({ ...base, agentCount: 2, skipped: false })).toBe(false);
        expect(shouldRedirectToOnboarding({ ...base, agentCount: 2, skipped: true })).toBe(false);
    });
    it('keeps redirecting when the agent count is unknown and not skipped', () => {
        expect(shouldRedirectToOnboarding({ ...base, agentCount: null, skipped: false })).toBe(true);
        expect(shouldRedirectToOnboarding({ ...base, agentCount: null, skipped: true })).toBe(false);
    });
    it('does not redirect when a key exists', () => {
        expect(shouldRedirectToOnboarding({ ...base, hasProviderKey: true, agentCount: 0, skipped: false })).toBe(false);
    });
    it('never redirects non-admins', () => {
        expect(shouldRedirectToOnboarding({ ...base, isAdmin: false, agentCount: 0, skipped: false })).toBe(false);
    });
});

describe('shouldShowSampleData', () => {
    it('shows only for an admin who skipped, has no key and has 0 agents', () => {
        expect(shouldShowSampleData({ ...base, agentCount: 0, skipped: true })).toBe(true);
        expect(shouldShowSampleData({ ...base, agentCount: 0, skipped: false })).toBe(false);
    });
    it('never shows when agents exist, with or without the skip cookie', () => {
        expect(shouldShowSampleData({ ...base, agentCount: 2, skipped: true })).toBe(false);
        expect(shouldShowSampleData({ ...base, agentCount: 2, skipped: false })).toBe(false);
    });
    it('never shows when the agent count is unknown', () => {
        expect(shouldShowSampleData({ ...base, agentCount: null, skipped: true })).toBe(false);
        expect(shouldShowSampleData({ ...base, agentCount: null, skipped: false })).toBe(false);
    });
    it('never shows once a key exists', () => {
        expect(shouldShowSampleData({ ...base, hasProviderKey: true, agentCount: 0, skipped: true })).toBe(false);
    });
    it('never shows to non-admins', () => {
        expect(shouldShowSampleData({ ...base, isAdmin: false, agentCount: 0, skipped: true })).toBe(false);
    });
});
