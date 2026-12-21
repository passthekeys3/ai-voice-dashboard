/**
 * White-label email: emails an agency's clients receive carry the agency's
 * name, logo and colour, come "from" the agency's name, take replies at the
 * agency's support address, and link to the agency's own domain. Nothing in
 * them mentions BuildVoiceAI.
 */

import type { AgencyBranding } from '@/types';
import { escapeHtml } from '@/lib/email/templates';

export interface WhiteLabelAgency {
    name: string;
    branding?: AgencyBranding | null;
    custom_domain?: string | null;
    domain_verified?: boolean | null;
}

export interface EmailIdentity {
    fromName: string;
    replyTo?: string;
    logoUrl?: string;
    color: string;
    portalUrl: string;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/i;

/** A display name safe for an email From header. */
export function safeDisplayName(name: string): string {
    return name.replace(/[\r\n\t]/g, ' ').replace(/[<>"\\,;:@]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function emailIdentity(agency: WhiteLabelAgency, appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://buildvoiceai.com'): EmailIdentity {
    const b = agency.branding ?? {};
    const fromName = safeDisplayName(b.company_name || agency.name || '') || 'Your account team';
    const replyTo = b.support_email && EMAIL.test(b.support_email) ? b.support_email : undefined;
    const logoUrl = b.logo_url && /^https:\/\//.test(b.logo_url) ? b.logo_url : undefined;
    const color = [b.primary_color, b.accent_color].find((c) => c && HEX_COLOR.test(c)) ?? '#0f172a';
    const domain = agency.custom_domain?.toLowerCase().trim();
    const portalUrl = agency.domain_verified && domain && DOMAIN.test(domain)
        ? `https://${domain}`
        : appUrl.replace(/\/$/, '');
    return { fromName, replyTo, logoUrl, color, portalUrl };
}

export function brandedLayout(identity: EmailIdentity, content: string): string {
    const name = escapeHtml(identity.fromName);
    const header = identity.logoUrl
        ? `<img src="${escapeHtml(identity.logoUrl)}" alt="${name}" style="max-height:48px;max-width:200px;" />`
        : `<h1 style="margin:0;font-size:20px;font-weight:700;color:${identity.color};">${name}</h1>`;
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8fafc;padding:40px 20px;"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
<tr><td style="padding:32px 32px 0;text-align:center;">${header}</td></tr>
<tr><td style="padding:24px 32px 32px;">${content}</td></tr>
<tr><td style="padding:24px 32px;border-top:1px solid #e2e8f0;text-align:center;">
<p style="margin:0;font-size:13px;color:#94a3b8;">${name}</p>
</td></tr>
</table></td></tr></table>
</body>
</html>`;
}

export function button(identity: EmailIdentity, href: string, label: string): string {
    return `<table cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr>
<td style="background-color:${identity.color};border-radius:8px;padding:12px 24px;">
<a href="${escapeHtml(href)}" style="color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;display:inline-block;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/** Invite a client user to set a password and open the agency's portal. */
export function clientInviteEmail(params: {
    identity: EmailIdentity;
    inviteeName?: string | null;
    clientName: string;
    acceptUrl: string;
}): { subject: string; html: string; text: string } {
    const { identity, inviteeName, clientName, acceptUrl } = params;
    const greeting = inviteeName ? `Hi ${inviteeName},` : 'Hi,';
    const subject = `${identity.fromName} invited you to your ${clientName} dashboard`;
    const help = identity.replyTo ? ` Questions? Reply to this email.` : '';
    return {
        subject,
        html: brandedLayout(identity, `
<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">
${escapeHtml(identity.fromName)} set up a dashboard for <strong>${escapeHtml(clientName)}</strong>, where you can see your AI agent&rsquo;s calls, recordings and results.
</p>
<p style="margin:0 0 24px;font-size:15px;color:#334155;line-height:1.6;">Choose a password to open it:</p>
${button(identity, acceptUrl, 'Set your password')}
<p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">This link works once. If it has expired, ask ${escapeHtml(identity.fromName)} to send a new invite.${escapeHtml(help)}</p>`),
        text: `${greeting}\n\n${identity.fromName} set up a dashboard for ${clientName}, where you can see your AI agent's calls, recordings and results.\n\nChoose a password to open it: ${acceptUrl}\n\nThis link works once. If it has expired, ask ${identity.fromName} to send a new invite.${help}`,
    };
}

/** Tell an existing user they now have access to another client's dashboard. */
export function clientAccessAddedEmail(params: {
    identity: EmailIdentity;
    inviteeName?: string | null;
    clientName: string;
}): { subject: string; html: string; text: string } {
    const { identity, inviteeName, clientName } = params;
    const greeting = inviteeName ? `Hi ${inviteeName},` : 'Hi,';
    const loginUrl = `${identity.portalUrl}/login`;
    const subject = `You now have access to the ${clientName} dashboard`;
    return {
        subject,
        html: brandedLayout(identity, `
<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${escapeHtml(greeting)}</p>
<p style="margin:0 0 24px;font-size:15px;color:#334155;line-height:1.6;">
${escapeHtml(identity.fromName)} gave you access to the <strong>${escapeHtml(clientName)}</strong> dashboard. Sign in with your existing password.
</p>
${button(identity, loginUrl, 'Sign in')}`),
        text: `${greeting}\n\n${identity.fromName} gave you access to the ${clientName} dashboard. Sign in with your existing password: ${loginUrl}`,
    };
}
