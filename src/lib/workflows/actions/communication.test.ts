import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handleSendEmail } from './communication';
import type { WorkflowAction } from '@/types';
import type { CallData } from './types';

function call(overrides: Partial<CallData> = {}): CallData {
    return {
        call_id: 'c1', agent_id: 'a1', agent_name: 'Bot', status: 'completed', direction: 'inbound',
        duration_seconds: 60, cost_cents: 1, summary: 'sum',
        extracted: { caller_email: 'jane@example.com', caller_name: '<b>Jane</b>', company: 'Acme & Co' },
        ...overrides,
    };
}
const action = (config: Record<string, string>) => ({ type: 'send_email', config }) as unknown as WorkflowAction;

describe('handleSendEmail with extracted fields', () => {
    const fetchMock = vi.fn();
    beforeEach(() => {
        process.env.RESEND_API_KEY = 'test_key';
        fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
        vi.stubGlobal('fetch', fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('sends to the extracted email and HTML-escapes extracted values in the body', async () => {
        const res = await handleSendEmail(action({
            to: '{{extracted.caller_email}}', subject: 'Hi {{extracted.company}}',
            body: '<p>Hi {{extracted.caller_name}} from {{extracted.company}} [{{extracted.missing}}]</p>',
            reply_to: 'sales@agency.com',
        }), call());
        expect(res.success).toBe(true);
        const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(sent.to).toEqual(['jane@example.com']);
        expect(sent.reply_to).toBe('sales@agency.com');
        expect(sent.html).toBe('<p>Hi &lt;b&gt;Jane&lt;/b&gt; from Acme &amp; Co []</p>');
    });

    it('returns a clear non-throwing result when no recipient was extracted', async () => {
        const res = await handleSendEmail(action({ to: '{{extracted.caller_email}}', subject: 'x' }), call({ extracted: {} }));
        expect(res).toEqual({ success: false, error: 'No recipient email extracted from call' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('still rejects invalid recipients and strips header-injection newlines', async () => {
        const bad = await handleSendEmail(action({ to: 'not-an-email', subject: 'x' }), call());
        expect(bad.error).toBe('Invalid email address format');
        const inj = await handleSendEmail(action({ to: '{{extracted.caller_email}}', subject: 'x' }),
            call({ extracted: { caller_email: 'a@b.com\r\nBcc: evil@x.com' } }));
        expect(inj.error).toBe('Invalid email address format');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('comes from the agency by name', async () => {
        await handleSendEmail(action({ to: 'a@b.com', subject: 'x' }), call(), 'Bright Agency');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).from).toMatch(/^"Bright Agency" <[^<>\s]+@[^<>\s]+>$/);
    });

    it.each([
        ['Acme Plumbing', 'Acme Plumbing'],
        ['  ', 'Bright Agency'],
        ['Acme" <evil@x.com>\r\nBcc: a@b.com', 'Acme evilx.com Bcc ab.com'], // can't change the address or add headers
    ])('uses the name set on the step (%j)', async (from_name, shown) => {
        await handleSendEmail(action({ to: 'a@b.com', subject: 'x', from_name }), call(), 'Bright Agency');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).from).toMatch(new RegExp(`^"${shown}" <[^<>\\s]+@[^<>\\s]+>$`));
    });

    it('validates reply_to', async () => {
        const res = await handleSendEmail(action({ to: 'a@b.com', subject: 'x', reply_to: 'nope' }), call());
        expect(res.success).toBe(false);
        expect(res.error).toMatch(/reply-to/i);
    });
});
