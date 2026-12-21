/**
 * Signed unsubscribe links for the monthly report. The token is an HMAC of the client and
 * address, so a link only works for the person it was sent to and nothing needs storing.
 */

import crypto from 'crypto';

function key(): string {
    const k = process.env.ENCRYPTION_KEY;
    if (!k) throw new Error('ENCRYPTION_KEY is not configured; cannot sign report unsubscribe links');
    return k;
}

export function unsubscribeToken(clientId: string, email: string): string {
    return crypto
        .createHmac('sha256', key())
        .update(`report-unsubscribe:${clientId}:${email.toLowerCase()}`)
        .digest('hex');
}

export function verifyUnsubscribeToken(clientId: string, email: string, token: string): boolean {
    try {
        if (typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) return false;
        const expected = Buffer.from(unsubscribeToken(clientId, email), 'hex');
        const given = Buffer.from(token, 'hex');
        return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    } catch {
        return false;
    }
}

export function unsubscribeUrls(portalUrl: string, clientId: string, email: string): { pageUrl: string; oneClickUrl: string } {
    const base = portalUrl.replace(/\/$/, '');
    const qs = `c=${encodeURIComponent(clientId)}&e=${encodeURIComponent(email)}&t=${unsubscribeToken(clientId, email)}`;
    return {
        pageUrl: `${base}/report-unsubscribe?${qs}`,
        oneClickUrl: `${base}/api/reports/unsubscribe?${qs}`,
    };
}
