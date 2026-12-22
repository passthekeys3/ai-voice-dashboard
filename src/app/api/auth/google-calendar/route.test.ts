import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/server', () => ({ createServiceClient: vi.fn() }));
vi.mock('@/lib/auth', () => ({
    getCurrentUser: vi.fn(async () => ({ agency: { id: 'agency-1' } })),
    isAgencyAdmin: () => true,
}));
vi.mock('@/lib/billing/tiers', () => ({ checkFeatureAccess: () => null }));

afterEach(() => vi.unstubAllEnvs());

describe('Google Calendar sign-in', () => {
    it('asks Google for calendar access and nothing else', async () => {
        vi.stubEnv('GOOGLE_CLIENT_ID', 'id');
        vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
        const { GET } = await import('./route');
        const response = await GET(new NextRequest('https://app.example.com/api/auth/google-calendar'));
        const url = new URL(response.headers.get('location')!);
        expect(url.host).toBe('accounts.google.com');
        expect(url.searchParams.get('scope')!.split(' ')).toEqual([
            'https://www.googleapis.com/auth/calendar.events',
            'https://www.googleapis.com/auth/calendar.readonly',
        ]);
    });
});
