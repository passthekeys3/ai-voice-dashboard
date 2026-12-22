import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const oauth = vi.hoisted(() => ({ approveAuthorization: vi.fn(), denyAuthorization: vi.fn(), revokeGrant: vi.fn() }));
const state = vi.hoisted(() => ({ signedIn: true, role: 'agency_admin' }));

vi.mock('@/lib/supabase/server', () => ({
    createAuthClient: async () => ({
        auth: { oauth, getUser: async () => ({ data: { user: state.signedIn ? { id: 'u1', email: 'a@b.test' } : null } }) },
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'u1', role: state.role, agency_id: 'ag1' }, error: null }) }) }) }),
    }),
    createServiceClient: () => ({
        from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'ag1', name: 'Agency' } }) }) }) }),
    }),
}));

import { POST } from './consent/route';
import { DELETE } from './[clientId]/route';

const BACK = 'https://claude.ai/cb?code=1&state=2';
const decide = (body: unknown) => POST(new NextRequest('http://localhost/api/assistants/consent', { method: 'POST', body: JSON.stringify(body) }));
const disconnect = (clientId: string) => DELETE(new NextRequest('http://localhost'), { params: Promise.resolve({ clientId }) });

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(state, { signedIn: true, role: 'agency_admin' });
    for (const fn of Object.values(oauth)) fn.mockReset();
    oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: BACK }, error: null });
    oauth.denyAuthorization.mockResolvedValue({ data: { redirect_url: 'https://claude.ai/cb?error=access_denied' }, error: null });
    oauth.revokeGrant.mockResolvedValue({ data: {}, error: null });
});

describe('POST /api/assistants/consent', () => {
    it('approves and returns where to go', async () => {
        const res = await decide({ authorization_id: 'abc', action: 'approve' });
        expect(await res.json()).toEqual({ redirect_url: BACK });
        expect(oauth.approveAuthorization).toHaveBeenCalledWith('abc', { skipBrowserRedirect: true });
        expect(oauth.denyAuthorization).not.toHaveBeenCalled();
    });

    it('declines', async () => {
        const res = await decide({ authorization_id: 'abc', action: 'deny' });
        expect((await res.json()).redirect_url).toContain('access_denied');
        expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    });

    it('lets client logins decline but not approve', async () => {
        state.role = 'client_admin';
        expect((await decide({ authorization_id: 'abc', action: 'approve' })).status).toBe(403);
        expect(oauth.approveAuthorization).not.toHaveBeenCalled();
        expect((await decide({ authorization_id: 'abc', action: 'deny' })).status).toBe(200);
    });

    it('needs a sign-in', async () => {
        state.signedIn = false;
        expect((await decide({ authorization_id: 'abc', action: 'approve' })).status).toBe(401);
        expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    });

    it.each([
        { authorization_id: '../../logout?x=', action: 'approve' },
        { authorization_id: 'abc', action: 'other' },
        {},
        null,
    ])('refuses %j before calling Supabase', async (body) => {
        expect((await decide(body)).status).toBe(400);
        expect(oauth.approveAuthorization).not.toHaveBeenCalled();
    });

    it('tells an expired request from an outage', async () => {
        oauth.approveAuthorization.mockResolvedValue({ data: null, error: { status: 404, code: 'oauth_authorization_not_found' } });
        const expired = await decide({ authorization_id: 'abc', action: 'approve' });
        expect(expired.status).toBe(400);
        expect((await expired.json()).error).toContain('expired');
        oauth.approveAuthorization.mockResolvedValue({ data: null, error: { status: 503 } });
        expect((await decide({ authorization_id: 'abc', action: 'approve' })).status).toBe(502);
    });

    it('never returns a script address', async () => {
        oauth.approveAuthorization.mockResolvedValue({ data: { redirect_url: 'javascript:alert(1)' }, error: null });
        expect((await decide({ authorization_id: 'abc', action: 'approve' })).status).toBe(400);
    });
});

describe('DELETE /api/assistants/[clientId]', () => {
    const ID = '11111111-1111-4111-8111-111111111111';

    it('disconnects', async () => {
        expect((await disconnect(ID)).status).toBe(200);
        expect(oauth.revokeGrant).toHaveBeenCalledWith({ clientId: ID });
    });

    it('treats an already disconnected assistant as done', async () => {
        oauth.revokeGrant.mockResolvedValue({ data: null, error: { status: 404, code: 'oauth_consent_not_found' } });
        expect((await disconnect(ID)).status).toBe(200);
    });

    it('reports failures', async () => {
        oauth.revokeGrant.mockResolvedValue({ data: null, error: { status: 500 } });
        expect((await disconnect(ID)).status).toBe(502);
    });

    it('needs a sign-in and a real ID', async () => {
        expect((await disconnect('nope')).status).toBe(400);
        state.signedIn = false;
        expect((await disconnect(ID)).status).toBe(401);
        expect(oauth.revokeGrant).not.toHaveBeenCalled();
    });
});
