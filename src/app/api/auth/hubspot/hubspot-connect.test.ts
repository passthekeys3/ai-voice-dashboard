import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';

vi.hoisted(() => {
    process.env.HUBSPOT_CLIENT_ID = 'app-id';
    process.env.HUBSPOT_CLIENT_SECRET = 'app-secret';
});
vi.mock('@/lib/auth', () => ({ getCurrentUser: async () => ({ id: 'u', agency: { id: 'agency-1' } }), isAgencyAdmin: () => true }));
vi.mock('@/lib/supabase/server', () => ({ createServiceClient: () => ({}) }));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => null }));

import { GET } from './route';

it('asks for every scope the HubSpot app requires', async () => {
    const res = await GET(new NextRequest('http://localhost/api/auth/hubspot'));
    const url = new URL(res.headers.get('location')!);
    expect(url.searchParams.get('scope')!.split(' ')).toEqual(['oauth', 'crm.objects.contacts.read', 'crm.objects.contacts.write']);
});
