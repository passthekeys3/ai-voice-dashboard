import { describe, expect, it } from 'vitest';
import { contactNumber, describeCall, formatPhoneNumber, phoneSearchDigits } from './display';

const inbound = { direction: 'inbound' as const, from_number: '+14155550142', to_number: '+14155550100' };
const outbound = { ...inbound, direction: 'outbound' as const };

describe('call display', () => {
    it('formats North American numbers and leaves the rest alone', () => {
        expect(formatPhoneNumber('+14155550142')).toBe('(415) 555-0142');
        for (const other of ['+442079460958', '+1 (415) 555-0142', 'anonymous', '+1415555']) expect(formatPhoneNumber(other)).toBe(other);
    });

    it('shows the other person, not our own number', () => {
        expect(contactNumber(inbound)).toBe('(415) 555-0142');
        expect(contactNumber(outbound)).toBe('(415) 555-0100');
        expect(contactNumber({ direction: 'inbound', to_number: '+14155550100' })).toBeNull();
    });

    it('describes a call with or without a number', () => {
        expect(describeCall(inbound)).toBe('Inbound call from (415) 555-0142');
        expect(describeCall(outbound)).toBe('Outbound call to (415) 555-0100');
        expect(describeCall({ direction: 'inbound' })).toBe('Inbound call');
        expect(describeCall({ direction: 'outbound' })).toBe('Outbound call');
    });

    it('finds a number however it is typed', () => {
        for (const typed of ['(415) 555-0142', '415-555-0142', '415.555.0142', '4155550142']) expect(phoneSearchDigits(typed)).toBe('4155550142');
        expect(phoneSearchDigits('+1 (415) 555-0142')).toBe('14155550142');
        for (const words of ['Sophie', '12', 'Suite 200', '()']) expect(phoneSearchDigits(words)).toBeNull();
    });
});
