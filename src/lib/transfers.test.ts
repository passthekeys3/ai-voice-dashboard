import { describe, expect, it } from 'vitest';
import { isRetellTransferTool, isVapiTransferTool, LABEL_MAX, retellTransferTools, validateTransfers, vapiTransferTools } from './transfers';

const desk = { label: 'Service desk', number: '+14155550142', when: 'The caller asks about a repair.' };
const sales = { label: 'Sales', number: '+442071234567', when: 'The caller wants to buy.' };

describe('validateTransfers', () => {
    it('tidies text and stores numbers in one format', () => {
        expect(validateTransfers([{ ...desk, label: '  Service\n desk ', number: '(415) 555-0142', extra: 1 }])).toEqual({ transfers: [desk] });
        expect(validateTransfers([])).toEqual({ transfers: [] });
    });

    it.each([
        ['not a list', 'x'],
        ['an empty entry', [null]],
        ['no label', [{ ...desk, label: ' ' }]],
        ['a label that would not fit at Vapi', [{ ...desk, label: 'x'.repeat(LABEL_MAX + 1) }]],
        ['no reason', [{ ...desk, when: '' }]],
        ['a bad number', [{ ...desk, number: '911' }]],
        ['a template variable as number', [{ ...desk, number: '{{number}}' }]],
        ['the same number twice', [desk, { ...sales, number: '415-555-0142' }]],
        ['too many', Array.from({ length: 6 }, (_, i) => ({ ...desk, number: `+1415555014${i}` }))],
    ])('refuses %s', (_, raw) => {
        expect(validateTransfers(raw)).toHaveProperty('error');
    });
});

describe('provider tools', () => {
    it('gives Retell one tool per destination, with unique names', () => {
        const tools = retellTransferTools([desk, sales]);
        expect(new Set(tools.map((t) => t.name)).size).toBe(2);
        expect(tools[1]).toMatchObject({
            type: 'transfer_call',
            transfer_destination: { type: 'predefined', number: sales.number },
            transfer_option: { type: 'cold_transfer' },
        });
        expect(tools[1].description).toContain(sales.when);
    });

    it('gives Vapi one tool with every destination, and none when there are none', () => {
        const [tool, ...rest] = vapiTransferTools([desk, sales]) as { type: string; destinations: { name: string; number: string }[] }[];
        expect(rest).toEqual([]);
        expect(tool.type).toBe('transferCall');
        expect(tool.destinations.map((d) => d.number)).toEqual([desk.number, sales.number]);
        expect(vapiTransferTools([])).toEqual([]);
        // Vapi's limit
        const [longest] = vapiTransferTools([{ ...desk, label: 'x'.repeat(LABEL_MAX) }]) as typeof tool[];
        expect(longest.destinations[0].name.length).toBeLessThanOrEqual(40);
    });

    it('recognises only our own tools', () => {
        expect(retellTransferTools([desk]).every(isRetellTransferTool)).toBe(true);
        expect(vapiTransferTools([desk]).every(isVapiTransferTool)).toBe(true);
        expect(isRetellTransferTool({ type: 'transfer_call', name: 'transfer_to_support' })).toBe(false);
        expect(isVapiTransferTool({ type: 'transferCall', destinations: [{ type: 'number', number: '+1' }] })).toBe(false);
        expect(isVapiTransferTool({ type: 'transferCall' })).toBe(false);
        expect(isVapiTransferTool({ type: 'endCall' })).toBe(false);
    });
});
