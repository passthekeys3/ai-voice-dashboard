import { OUTCOME_LABELS } from '@/lib/calls/outcomes';
import type { Call } from '@/types';

/** +14155550142 as (415) 555-0142. Anything that isn't a US or Canadian number is left as it is. */
export function formatPhoneNumber(number: string): string {
    const digits = number.match(/^\+1(\d{10})$/)?.[1];
    return digits ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : number;
}

type CallParties = Pick<Call, 'direction' | 'from_number' | 'to_number'>;

/** The person's number: who called in, or who the agent called. Browser calls have none. */
export function contactNumber(call: CallParties): string | null {
    const number = call.direction === 'outbound' ? call.to_number : call.from_number;
    return number ? formatPhoneNumber(number) : null;
}

/** "Inbound call from (415) 555-0142" */
export function describeCall(call: CallParties): string {
    const number = contactNumber(call);
    if (call.direction === 'outbound') return number ? `Outbound call to ${number}` : 'Outbound call';
    return number ? `Inbound call from ${number}` : 'Inbound call';
}

/**
 * Digits to look for when a search is a phone number, however it is typed, since the numbers
 * are stored as +14155550142 but shown as (415) 555-0142. Null when it is not a phone number.
 */
export function phoneSearchDigits(search: string): string | null {
    if (!/^[\d\s()+.-]+$/.test(search)) return null;
    const digits = search.replace(/\D/g, '');
    return digits.length >= 3 ? digits : null;
}

/**
 * What came of a finished call, when call analysis ran. Null when all we know is its status.
 * `win` marks the results a business is after.
 */
export function callOutcome(call: Pick<Call, 'status' | 'metadata'>): { label: string; win: boolean } | null {
    const outcome = call.metadata?.ai_analysis?.call_outcome;
    if (call.status !== 'completed' || !outcome || !Object.hasOwn(OUTCOME_LABELS, outcome)) return null;
    return {
        label: OUTCOME_LABELS[outcome as keyof typeof OUTCOME_LABELS],
        win: outcome === 'appointment_booked' || outcome === 'sale_completed',
    };
}
