import { beforeEach, describe, expect, it, vi } from 'vitest';

let host: string;
let agency: unknown;
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host }) }));
vi.mock('@/lib/getAgencyFromDomain', () => ({
    getAgencyFromDomain: async () => agency,
    isPlatformDomain: (h: string) => h.endsWith('buildvoiceai.com'),
}));
const { default: manifest } = await import('./manifest');

beforeEach(() => { host = 'buildvoiceai.com'; agency = null; });

describe('manifest', () => {
    it('is ours on our domain', async () => {
        expect(await manifest()).toMatchObject({ name: 'BuildVoiceAI', icons: [{ src: '/icon.svg' }, { src: '/apple-icon' }] });
    });

    it("carries the agency's name and icon on theirs", async () => {
        host = 'portal.acme.test';
        agency = { name: 'Acme LLC', branding: { company_name: 'Acme Voice', logo_url: 'https://acme.test/logo.png' } };
        expect(await manifest()).toMatchObject({ name: 'Acme Voice', short_name: 'Acme Voice', icons: [{ src: 'https://acme.test/logo.png' }] });
    });

    it('never names us on a domain we cannot match', async () => {
        host = 'portal.unknown.test';
        expect(JSON.stringify(await manifest())).not.toMatch(/buildvoice/i);
    });
});
