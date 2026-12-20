import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let signatureValid = true;
const verify = vi.fn(async () => signatureValid);
const clearConnections = vi.fn(async (_supabase: unknown, _locationId: string) => ({ agencyIds: ['a1'], clientIds: ['c1'] }));
const inserted: { table: string; row: Record<string, unknown> }[] = [];

vi.mock('@/lib/integrations/ghl/webhook-signature', () => ({
    verifyGhlWebhookSignature: (...args: unknown[]) => (verify as (...a: unknown[]) => Promise<boolean>)(...args),
}));

vi.mock('@/lib/integrations/ghl/uninstall', () => ({
    clearConnectionsForLocation: (supabase: unknown, locationId: string) => clearConnections(supabase, locationId),
}));

vi.mock('@/lib/supabase/server', () => ({
    createServiceClient: () => ({
        from: (table: string) => ({
            insert: (row: Record<string, unknown>) => {
                inserted.push({ table, row });
                return Promise.resolve({ error: null });
            },
        }),
    }),
}));

import { POST } from './route';

function request(body: unknown, headers: Record<string, string> = { 'x-ghl-signature': 'sig', 'x-ghl-signature-kid': 'Xw3n1f8QeVZb2K0d' }) {
    return new NextRequest('http://localhost/api/ghl/platform-webhook', {
        method: 'POST',
        headers,
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

describe('POST /api/ghl/platform-webhook', () => {
    beforeEach(() => {
        signatureValid = true;
        verify.mockClear();
        clearConnections.mockClear();
        inserted.length = 0;
    });

    it('rejects a request without a signature header (401)', async () => {
        const res = await POST(request({ type: 'UNINSTALL', locationId: 'L' }, {}));
        expect(res.status).toBe(401);
        expect(clearConnections).not.toHaveBeenCalled();
    });

    it('rejects an invalid signature (401) and does not act on the payload', async () => {
        signatureValid = false;
        const res = await POST(request({ type: 'UNINSTALL', locationId: 'L' }));
        expect(res.status).toBe(401);
        expect(clearConnections).not.toHaveBeenCalled();
    });

    it('passes the raw body, signature and kid to the verifier', async () => {
        const raw = JSON.stringify({ type: 'INSTALL', locationId: 'L' });
        await POST(request(raw));
        expect(verify).toHaveBeenCalledWith(raw, 'sig', 'Xw3n1f8QeVZb2K0d');
    });

    it('returns 400 for a signed but malformed body', async () => {
        const res = await POST(request('not json'));
        expect(res.status).toBe(400);
    });

    it('clears the stored connection on a location-level UNINSTALL and records it', async () => {
        const res = await POST(request({ type: 'UNINSTALL', appId: 'app1', locationId: 'LOC1' }));
        expect(res.status).toBe(200);
        expect(clearConnections).toHaveBeenCalledTimes(1);
        expect(clearConnections.mock.calls[0][1]).toBe('LOC1');
        const log = inserted.find(i => i.table === 'integration_events');
        expect(log?.row).toMatchObject({ provider: 'ghl', event_type: 'app_uninstall', location_id: 'LOC1' });
    });

    it('acknowledges a company-level UNINSTALL without touching any connection', async () => {
        const res = await POST(request({ type: 'UNINSTALL', appId: 'app1', companyId: 'COMP1' }));
        expect(res.status).toBe(200);
        expect(clearConnections).not.toHaveBeenCalled();
    });

    it('acknowledges INSTALL and unknown event types', async () => {
        expect((await POST(request({ type: 'INSTALL', locationId: 'L', companyId: 'C' }))).status).toBe(200);
        expect((await POST(request({ type: 'SomethingNew', locationId: 'L' }))).status).toBe(200);
        expect(clearConnections).not.toHaveBeenCalled();
    });
});
