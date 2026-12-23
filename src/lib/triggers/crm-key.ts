/**
 * The key a CRM workflow sends to start a call. GoHighLevel and HubSpot can't sign a request with a
 * secret of ours, but both can send a fixed header. Only a hash is stored. Server only (node:crypto).
 */

import crypto from 'node:crypto';

const hash = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

/** The key names its agency, so finding the agency needs no search. */
export function createCrmKey(agencyId: string): { key: string; key_hash: string; key_hint: string } {
    const key = `crm_${agencyId.replaceAll('-', '')}_${crypto.randomBytes(32).toString('hex')}`;
    return { key, key_hash: hash(key), key_hint: key.slice(-4) };
}

/** The agency a key claims to belong to. Check the key itself with `isCrmKey`. */
export function agencyIdFromCrmKey(key: string): string | null {
    const id = key.match(/^crm_([0-9a-f]{32})_[0-9a-f]{64}$/)?.[1];
    return id ? id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') : null;
}

export function isCrmKey(key: string, keyHash: string | undefined): boolean {
    if (!keyHash || !/^[0-9a-f]{64}$/.test(keyHash)) return false;
    return crypto.timingSafeEqual(Buffer.from(hash(key), 'hex'), Buffer.from(keyHash, 'hex'));
}
