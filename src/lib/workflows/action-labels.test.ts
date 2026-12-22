import { describe, it, expect } from 'vitest';
import { actionTypeLabel, actionTypeLabels } from './action-labels';
import { ALLOWED_ACTION_TYPES_LIST } from './constants';

describe('actionTypeLabel', () => {
    it('has a label for every allowed action type', () => {
        expect(Object.keys(actionTypeLabels).sort()).toEqual([...ALLOWED_ACTION_TYPES_LIST].sort());
        expect(actionTypeLabel('send_email')).toBe('Send Email');
    });

    it('falls back to readable text for unknown types', () => {
        expect(actionTypeLabel('email')).toBe('Email');
        expect(actionTypeLabel('old_crm_sync')).toBe('Old crm sync');
        expect(actionTypeLabel('constructor')).toBe('Constructor');
        expect(actionTypeLabel('')).toBe('Unknown action');
    });
});
