import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const pool = vi.hoisted(() => ({ addWorkspace: vi.fn(), assignToWaitingCustomers: vi.fn(), ensureWorkspace: vi.fn() }));
const from = vi.hoisted(() => vi.fn());
let admin: boolean;
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => ({ email: 'someone@example.test' }) }));
vi.mock('@/lib/admin', () => ({ isPlatformAdmin: () => admin }));
vi.mock('@/lib/providers/retell-pool', () => pool);
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({ from }) }));

import { POST as add } from './route';
import { POST as assign } from './assign/route';
import { PATCH as retire } from './[id]/route';

const ID = '00000000-0000-4000-8000-000000000000';
const request = (method: string, body: unknown) => new NextRequest('http://localhost/x', { method, body: JSON.stringify(body) });

beforeEach(() => {
    admin = true;
    vi.resetAllMocks();
    pool.addWorkspace.mockResolvedValue(null);
    pool.assignToWaitingCustomers.mockResolvedValue(1);
});

describe('workspace admin routes', () => {
    it('refuse everyone but the platform admin', async () => {
        admin = false;
        const results = await Promise.all([
            add(request('POST', { label: 'Pool 1', api_key: 'key_1' })),
            assign(request('POST', { agency_id: ID })),
            retire(request('PATCH', { status: 'retired' }), { params: Promise.resolve({ id: ID }) }),
        ]);
        expect(results.map((r) => r.status)).toEqual([403, 403, 403]);
        expect(pool.addWorkspace).not.toHaveBeenCalled();
        expect(pool.ensureWorkspace).not.toHaveBeenCalled();
        expect(from).not.toHaveBeenCalled();
    });

    it('add a workspace, then serve waiting customers', async () => {
        const res = await add(request('POST', { label: ' Pool 1 ', api_key: ' key_1 ' }));
        expect(await res.json()).toEqual({ assigned: 1 });
        expect(pool.addWorkspace).toHaveBeenCalledWith('Pool 1', 'key_1');
    });

    it('explain why a workspace was not added or assigned', async () => {
        pool.addWorkspace.mockResolvedValue('This key was already added.');
        const added = await add(request('POST', { label: 'Pool 1', api_key: 'key_1' }));
        expect([added.status, (await added.json()).error]).toEqual([400, 'This key was already added.']);
        expect(pool.assignToWaitingCustomers).not.toHaveBeenCalled();

        pool.ensureWorkspace.mockResolvedValue({ assigned: false, reason: 'None left' });
        const assigned = await assign(request('POST', { agency_id: ID }));
        expect([assigned.status, (await assigned.json()).error]).toEqual([409, 'None left']);
    });
});
