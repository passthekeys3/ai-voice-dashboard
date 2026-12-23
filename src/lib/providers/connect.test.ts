import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectProvider } from './connect';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const calls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.map(([url, init]) => [url, init.body ? JSON.parse(init.body) : undefined]);

afterEach(() => vi.unstubAllGlobals());

describe('connectProvider', () => {
    it('saves the trimmed key and checks it', async () => {
        const f = vi.fn()
            .mockResolvedValueOnce(json({ success: true }))
            .mockResolvedValueOnce(json({ results: { agents: { synced: 0, failedProviders: [] } } }));
        vi.stubGlobal('fetch', f);
        await connectProvider('retell', ' key_1 ');
        expect(calls(f)).toEqual([['/api/settings', { retell_api_key: 'key_1' }], ['/api/sync', undefined]]);
    });

    it('removes the key again when the provider rejects it', async () => {
        const f = vi.fn()
            .mockResolvedValueOnce(json({ success: true }))
            .mockResolvedValueOnce(json({ results: { agents: { failedProviders: ['vapi'] } } }))
            .mockResolvedValueOnce(json({ success: true }));
        vi.stubGlobal('fetch', f);
        await expect(connectProvider('vapi', 'bad')).rejects.toThrow(/Vapi didn't accept that key/);
        expect(calls(f)[2]).toEqual(['/api/settings', { vapi_api_key: '' }]);
    });

    it('keeps the key when the check itself fails, since the key may be fine', async () => {
        const f = vi.fn()
            .mockResolvedValueOnce(json({ success: true }))
            .mockResolvedValueOnce(json({ error: 'x' }, 504));
        vi.stubGlobal('fetch', f);
        await expect(connectProvider('retell', 'key_1')).rejects.toThrow(/could not check it/);
        expect(f).toHaveBeenCalledTimes(2);
    });

    it('passes on why a key could not be saved, without checking it', async () => {
        const f = vi.fn().mockResolvedValueOnce(json({ error: 'Invalid Bland API key format' }, 400));
        vi.stubGlobal('fetch', f);
        await expect(connectProvider('bland', 'a b')).rejects.toThrow('Invalid Bland API key format');
        expect(f).toHaveBeenCalledTimes(1);
    });
});
