/**
 * Passing a live call to a person. Each destination becomes a transfer tool on the provider's
 * agent. Without that tool an agent can only say it is connecting someone.
 */

import { normalizePhoneToE164 } from '@/lib/validation/phone';

export const MAX_TRANSFERS = 5;
export const LABEL_MAX = 25;
export const WHEN_MAX = 300;

export interface TransferDestination {
    /** Who answers, e.g. "Service desk" */
    label: string;
    /** E.164 */
    number: string;
    /** When the agent should use it, in plain words */
    when: string;
}

type Tool = Record<string, unknown>;

/** How our tools are told apart from ones added in the provider's own dashboard, which are left alone */
const RETELL_PREFIX = 'dashboard_transfer_';
const VAPI_PREFIX = 'Dashboard: ';

export function validateTransfers(raw: unknown): { transfers: TransferDestination[] } | { error: string } {
    if (!Array.isArray(raw)) return { error: 'Send a list of transfers.' };
    if (raw.length > MAX_TRANSFERS) return { error: `An agent can have up to ${MAX_TRANSFERS} transfers.` };

    const transfers: TransferDestination[] = [];
    for (const item of raw) {
        const text = (key: string) => typeof item?.[key] === 'string' ? item[key].replace(/\s+/g, ' ').trim() as string : '';
        const [label, when, typed] = [text('label'), text('when'), text('number')];
        if (!label || label.length > LABEL_MAX) return { error: `Say who answers, in up to ${LABEL_MAX} characters.` };
        if (!when || when.length > WHEN_MAX) return { error: `Say when to transfer to ${label}, in up to ${WHEN_MAX} characters.` };
        const phone = normalizePhoneToE164(typed);
        if ('error' in phone) return { error: `Check the number for ${label}. Outside the US and Canada, start with + and the country code.` };
        if (transfers.some((t) => t.number === phone.phone)) return { error: `${label} has the same number as another transfer.` };
        transfers.push({ label, number: phone.phone, when });
    }
    return { transfers };
}

const describe = ({ label, when }: TransferDestination) =>
    `Transfer the caller to a person: ${label}. When to use it: ${when}`;

/** Retell general_tools entries, one per destination. */
export function retellTransferTools(transfers: TransferDestination[]): Tool[] {
    return transfers.map((t, i) => ({
        type: 'transfer_call',
        name: `${RETELL_PREFIX}${i + 1}`,
        description: describe(t),
        transfer_destination: { type: 'predefined', number: t.number },
        transfer_option: { type: 'cold_transfer' },
        speak_during_execution: true,
        execution_message_type: 'static_text',
        execution_message_description: 'One moment while I connect you.',
    }));
}

/** Vapi model.tools entries: one tool, and the model picks the destination by its description. */
export function vapiTransferTools(transfers: TransferDestination[]): Tool[] {
    if (transfers.length === 0) return [];
    return [{
        type: 'transferCall',
        destinations: transfers.map((t) => ({
            type: 'number',
            name: `${VAPI_PREFIX}${t.label}`,
            number: t.number,
            description: describe(t),
            message: 'One moment while I connect you.',
            transferPlan: {
                mode: 'blind-transfer',
                // Only on Vapi numbers and SIP trunks, in accounts where Vapi has fallback turned on.
                // Everywhere else an unanswered call ends.
                fallbackPlan: {
                    message: 'Sorry, nobody could pick up just now. Can I take a message for them?',
                    endCallEnabled: false,
                },
            },
        })),
    }];
}

export const isRetellTransferTool = (tool: Tool): boolean =>
    tool.type === 'transfer_call' && typeof tool.name === 'string' && tool.name.startsWith(RETELL_PREFIX);

export function isVapiTransferTool(tool: Tool): boolean {
    const destinations = tool.type === 'transferCall' && Array.isArray(tool.destinations) ? tool.destinations as Tool[] : [];
    return destinations.length > 0
        && destinations.every((d) => typeof d.name === 'string' && d.name.startsWith(VAPI_PREFIX));
}
