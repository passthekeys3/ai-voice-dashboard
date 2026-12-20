/**
 * Cookie names for onboarding display preferences.
 * Safe to import from client code. These cookies only change what the
 * dashboard shows; nothing security-related may depend on them.
 */
export const ONBOARDING_SKIPPED_COOKIE = 'onboarding_skipped';
export const SETUP_CHECKLIST_DISMISSED_COOKIE = 'setup_checklist_dismissed';

export const ONBOARDING_SKIPPED_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
export const SETUP_CHECKLIST_DISMISSED_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

/** Build a document.cookie string for a display-preference cookie. */
export function buildPreferenceCookie(name: string, maxAge: number, secure: boolean): string {
    return `${name}=1; path=/; max-age=${maxAge}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
