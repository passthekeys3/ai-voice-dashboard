import { afterEach, expect, it, vi } from 'vitest';
import { upsertContact } from './contacts';

afterEach(() => vi.unstubAllGlobals());

// HubSpot's "original source" is a pick-list, and one bad value makes it reject the whole update.
it('never writes to HubSpot\'s own source field', async () => {
    const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify(
        url.includes('/search') ? { total: 0, results: [] } : { id: '1', properties: {} })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await upsertContact({ accessToken: 't' }, '+15551234567', { firstName: 'Jane', tags: ['inbound-call'] });

    expect(result).toEqual({ success: true, contactId: '1', isNew: true });
    const sent = fetchMock.mock.calls.map((c) => (c as unknown as [string, RequestInit])[1]);
    const update = sent.find((init) => init.method === 'PATCH');
    expect(JSON.parse(update!.body as string).properties).toEqual({ firstname: 'Jane', ai_call_tags: 'inbound-call' });
});
