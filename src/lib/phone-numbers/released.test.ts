import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase, type Tables } from '@/lib/mcp/fake-supabase';
import type { Workspace } from '@/lib/providers/workspaces';
import { ListedNumbers, releaseAtProvider } from './released';

vi.mock('@/lib/retry', () => ({ fetchWithRetry: (url: string, init: RequestInit) => fetch(url, init) }));

const RETELL: Workspace[] = [{ provider: 'retell', apiKey: 'main' }, { provider: 'retell', apiKey: 'client' }];
const HERE = { id: 'here', agency_id: 'a', provider: 'retell', status: 'active', external_id: '+15125550001', phone_number: '+15125550001' };
const GONE = { ...HERE, id: 'gone', external_id: '+15125550002', phone_number: '+15125550002' };

let tables: Tables;
let answer: (key: string) => number;
const requests: string[] = [];
const statusOf = (id: string) => tables.phone_numbers.find((n) => n.id === id)?.status;

const sync = (numbers: { external_id: string; phone_number: string }[], { fail = false, workspaces = RETELL } = {}) => {
    const listed = new ListedNumbers();
    listed.add('retell', numbers);
    if (fail) listed.fail('retell');
    return listed.handleReleased(fakeSupabase(tables) as never, 'a', workspaces);
};

beforeEach(() => {
    requests.length = 0;
    answer = () => 422;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
        requests.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`);
        const auth = new Headers(init.headers).get('Authorization') ?? '';
        const status = answer(auth.replace('Bearer ', ''));
        return new Response(status === 204 ? null : '{}', { status, headers: { 'Content-Type': 'application/json' } });
    }));
    tables = { phone_numbers: [{ ...HERE }, { ...GONE }] };
});

describe('numbers deleted at the provider', () => {
    it('are marked released once every workspace says they are gone', async () => {
        expect(await sync([HERE])).toEqual([GONE.phone_number]);
        expect([statusOf('here'), statusOf('gone')]).toEqual(['active', 'released']);
        expect(requests).toEqual(Array(2).fill('GET /get-phone-number/%2B15125550002'));
    });

    it('are found when the workspace has no numbers left', async () => {
        expect(await sync([])).toHaveLength(2);
    });

    it('stay when a client workspace still has them', async () => {
        answer = (key) => (key === 'client' ? 200 : 422);
        expect(await sync([HERE])).toEqual([]);
        expect(statusOf('gone')).toBe('active');
    });

    it.each([401, 429, 500])('stay when the provider answers %i', async (status) => {
        answer = () => status;
        expect(await sync([HERE])).toEqual([]);
        expect(statusOf('gone')).toBe('active');
    });

    it('stay when a workspace could not be listed', async () => {
        expect(await sync([HERE], { fail: true })).toEqual([]);
        expect(requests).toEqual([]);
    });

    it('stay when they never came from a provider', async () => {
        tables.phone_numbers = [{ ...GONE, external_id: null }];
        expect(await sync([])).toEqual([]);
        expect(statusOf('gone')).toBe('active');
        expect(requests).toEqual([]);
    });

    it('leave other agencies and other providers alone', async () => {
        tables.phone_numbers.push({ ...GONE, id: 'other', agency_id: 'b' }, { ...GONE, id: 'vapi', provider: 'vapi' });
        await sync([HERE]);
        expect([statusOf('other'), statusOf('vapi')]).toEqual(['active', 'active']);
    });
});

describe('releaseAtProvider', () => {
    it('deletes with the address Retell documents, in the workspace that has the number', async () => {
        answer = (key) => (key === 'client' ? 204 : 422);
        expect(await releaseAtProvider(GONE, RETELL)).toBe('released');
        expect(requests).toEqual(Array(2).fill('DELETE /delete-phone-number/%2B15125550002'));
    });

    it('says so when the number was already gone or we have no key', async () => {
        expect(await releaseAtProvider(GONE, RETELL)).toBe('gone');
        expect(await releaseAtProvider({ ...GONE, provider: 'vapi' }, RETELL)).toBe('no_key');
    });

    it.each([401, 500])('throws on %i, so the number is not hidden while it is still billed', async (status) => {
        answer = () => status;
        await expect(releaseAtProvider(GONE, RETELL)).rejects.toThrow();
    });

    it('deletes a Vapi number by its Vapi ID', async () => {
        answer = () => 200;
        await releaseAtProvider({ ...GONE, provider: 'vapi', external_id: 'vapi-id' }, [{ provider: 'vapi', apiKey: 'k' }]);
        expect(requests).toEqual(['DELETE /phone-number/vapi-id']);
    });
});
