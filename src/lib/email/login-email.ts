/** Emails about a login's address and password: the agency's brand for its clients, ours for everyone else. */

import { escapeHtml } from '@/lib/email/templates';
import { brandedLayout, button, emailIdentity, type EmailIdentity } from '@/lib/email/white-label';
import { sendEmail } from '@/lib/email/send';
import { LINK_HOURS, maskEmail } from '@/lib/auth/login-email';
import { isClientUser } from '@/lib/auth';
import type { AuthUser } from '@/types';

export function loginEmailIdentity(account: AuthUser): EmailIdentity {
    return isClientUser(account)
        ? emailIdentity(account.agency)
        // From configuration, never from a request header, so the link can't be redirected
        : emailIdentity({ name: 'BuildVoiceAI' });
}

const p = (html: string) => `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${html}</p>`;

interface Message { subject: string; html: string; text: string }

/** To the new address: nothing changes until this link is used. */
export function confirmMessage(identity: EmailIdentity, params: { from: string; url: string }): Message {
    const { from, url } = params;
    const end = `This link works once, for ${LINK_HOURS} hours. If you didn't ask for this, ignore this email and nothing will change.`;
    return {
        subject: `Confirm your new ${identity.fromName} login email`,
        html: brandedLayout(identity, `
${p('Hi,')}
${p(`Confirm this address to use it to sign in to ${escapeHtml(identity.fromName)} instead of <strong>${escapeHtml(from)}</strong>. Your password stays the same.`)}
${button(identity, url, 'Confirm new email')}
${p(escapeHtml(end))}`),
        text: `Hi,\n\nConfirm this address to use it to sign in to ${identity.fromName} instead of ${from}. Your password stays the same.\n\n${url}\n\n${end}`,
    };
}

/** To the current address, as soon as a change is requested. */
export function requestedMessage(identity: EmailIdentity, params: { to: string; url: string }): Message {
    const { url } = params;
    const to = maskEmail(params.to);
    const end = 'If this was you, there is nothing to do here. If it wasn\'t, stop the change, then reset your password, because someone knows it.';
    return {
        subject: `Request to change your ${identity.fromName} login email`,
        html: brandedLayout(identity, `
${p('Hi,')}
${p(`Someone signed in to your account asked to change its login email to <strong>${escapeHtml(to)}</strong>. It changes once they confirm that address.`)}
${p(escapeHtml(end))}
${button(identity, url, 'Stop this change')}`),
        text: `Hi,\n\nSomeone signed in to your account asked to change its login email to ${to}. It changes once they confirm that address.\n\n${end}\n\nStop this change: ${url}`,
    };
}

/** To the previous address, once the change is made. */
export function changedMessage(identity: EmailIdentity, params: { to: string }): Message {
    const to = maskEmail(params.to);
    const help = identity.replyTo
        ? 'If you didn\'t do this, reply to this email right away.'
        : `If you didn't do this, contact ${identity.fromName} right away.`;
    return {
        subject: `Your ${identity.fromName} login email was changed`,
        html: brandedLayout(identity, `
${p('Hi,')}
${p(`Your login email is now <strong>${escapeHtml(to)}</strong>. This address no longer signs in.`)}
${p(escapeHtml(help))}`),
        text: `Hi,\n\nYour login email is now ${to}. This address no longer signs in.\n\n${help}`,
    };
}

/** To someone who forgot their password. */
export function resetPasswordMessage(identity: EmailIdentity, params: { url: string }): Message {
    const { url } = params;
    const end = 'This link works once and expires soon. If you didn\'t ask for this, ignore this email and your password stays the same.';
    return {
        subject: `Reset your ${identity.fromName} password`,
        html: brandedLayout(identity, `
${p('Hi,')}
${p(`Choose a new password for ${escapeHtml(identity.fromName)}:`)}
${button(identity, url, 'Choose a new password')}
${p(escapeHtml(end))}`),
        text: `Hi,\n\nChoose a new password for ${identity.fromName}:\n${url}\n\n${end}`,
    };
}

export function sendLoginEmail(identity: EmailIdentity, to: string, message: Message): Promise<boolean> {
    return sendEmail({ to, ...message, fromName: identity.fromName, replyTo: identity.replyTo });
}
