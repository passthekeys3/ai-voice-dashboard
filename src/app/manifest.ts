import type { MetadataRoute } from 'next';
import { headers } from 'next/headers';
import { getAgencyFromDomain } from '@/lib/getAgencyFromDomain';
import { isPlatformDomain } from '@/lib/platform-domains';

/** What "Add to Home Screen" uses. On an agency's own domain it carries their name and icon, never ours. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
    const host = (await headers()).get('host') || 'localhost';
    const agency = await getAgencyFromDomain(host);
    const base = { start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#ffffff' } as const;

    if (agency || !isPlatformDomain(host)) {
        const name = agency?.branding?.company_name || agency?.name || 'Client portal';
        const icon = agency?.branding?.favicon_url || agency?.branding?.logo_url;
        return { ...base, name, short_name: name, icons: icon ? [{ src: icon, sizes: 'any' }] : [] };
    }

    return {
        ...base,
        name: 'BuildVoiceAI',
        short_name: 'BuildVoiceAI',
        description: 'AI Voice Agent Platform for Agencies & Businesses',
        icons: [
            { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
            { src: '/apple-icon', sizes: '180x180', type: 'image/png' },
        ],
    };
}
