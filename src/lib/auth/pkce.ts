import crypto from 'crypto';

export const CALENDLY_VERIFIER_COOKIE = 'calendly_code_verifier';

/** A one-time secret and its SHA-256 hash (RFC 7636, S256). */
export function createPkcePair(): { verifier: string; challenge: string } {
    const verifier = crypto.randomBytes(32).toString('base64url');
    return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}
