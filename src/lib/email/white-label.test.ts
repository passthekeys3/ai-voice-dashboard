import { describe, it, expect } from 'vitest';
import { emailIdentity, safeDisplayName, clientInviteEmail } from './white-label';
import { fromWithName } from './send';

describe('emailIdentity', () => {
    it('uses the agency brand and its verified custom domain', () => {
        const id = emailIdentity({
            name: 'Acme Agency LLC',
            branding: { company_name: 'Acme Voice', support_email: 'help@acme.io', logo_url: 'https://cdn.acme.io/logo.png', primary_color: '#112233' },
            custom_domain: 'Portal.Acme.io',
            domain_verified: true,
        }, 'https://app.example.com');
        expect(id).toEqual({
            fromName: 'Acme Voice',
            replyTo: 'help@acme.io',
            logoUrl: 'https://cdn.acme.io/logo.png',
            color: '#112233',
            portalUrl: 'https://portal.acme.io',
        });
    });

    it('falls back to the app URL when the domain is not verified, and drops unsafe values', () => {
        const id = emailIdentity({
            name: 'Acme',
            branding: { support_email: 'not an email', logo_url: 'http://insecure/logo.png', primary_color: 'red;background:url(x)' },
            custom_domain: 'portal.acme.io',
            domain_verified: false,
        }, 'https://app.example.com/');
        expect(id.portalUrl).toBe('https://app.example.com');
        expect(id.replyTo).toBeUndefined();
        expect(id.logoUrl).toBeUndefined();
        expect(id.color).toBe('#0f172a');
    });
});

describe('safeDisplayName / fromWithName', () => {
    it('strips header-breaking characters', () => {
        expect(safeDisplayName('Evil "Co" <x@y.com>\r\nBcc: a@b.com')).toBe('Evil Co xy.com Bcc ab.com');
    });
    it('keeps the platform address and swaps the name', () => {
        expect(fromWithName('BuildVoiceAI <noreply@buildvoiceai.com>', 'Acme Voice')).toBe('"Acme Voice" <noreply@buildvoiceai.com>');
        expect(fromWithName('noreply@buildvoiceai.com', 'Acme')).toBe('"Acme" <noreply@buildvoiceai.com>');
        expect(fromWithName('BuildVoiceAI <noreply@buildvoiceai.com>')).toBe('BuildVoiceAI <noreply@buildvoiceai.com>');
    });
});

describe('clientInviteEmail', () => {
    const identity = emailIdentity({ name: 'Acme <b>Voice</b>' }, 'https://app.example.com');
    const msg = clientInviteEmail({
        identity,
        inviteeName: 'Ana <script>',
        clientName: 'Bright Dental',
        acceptUrl: 'https://app.example.com/confirm?token_hash=abc&type=invite&next=%2Freset-password',
    });

    it('never mentions the platform', () => {
        expect(msg.html).not.toMatch(/BuildVoiceAI/i);
        expect(msg.text).not.toMatch(/BuildVoiceAI/i);
    });

    it('escapes user-supplied text and keeps the link', () => {
        expect(msg.html).not.toContain('<script>');
        expect(msg.html).toContain('Ana &lt;script&gt;');
        expect(msg.html).toContain('token_hash=abc&amp;type=invite');
        expect(msg.subject).toContain('Bright Dental');
    });
});
