/** Strips HTML-sensitive and control characters from a name. */
export const cleanName = (value: string): string => value.replace(/[<>&]/g, '').replace(/[\x00-\x1f]/g, '').trim();

/**
 * The agency name to create at sign-up. It's optional: without one we use the
 * person's own name, and they can change it in Settings.
 */
export function agencyNameOrDefault(agencyName: string, personName: string): string {
    return cleanName(agencyName) || `${cleanName(personName)}'s Agency`;
}
