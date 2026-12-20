/**
 * OAuth scopes requested from HighLevel.
 *
 * Least privilege, derived from the API calls the integration actually makes
 * (src/lib/integrations/ghl/*). HighLevel's marketplace review asks for this.
 * The same list must be enabled on the Marketplace app under
 * Advanced Settings > Auth (scopes are only editable while the app is a draft).
 *
 *   contacts.readonly / contacts.write   find/create/update contacts, tags, custom
 *                                        fields, notes, add to workflow
 *   calendars.readonly                   list calendars, free slots
 *   calendars/events.readonly            read an appointment
 *   calendars/events.write               book / update / cancel appointments
 *   opportunities.readonly / .write      list pipelines, find/create/update opportunities
 *   oauth.write                          call "Uninstall Application" when an agency
 *                                        disconnects (marketplace requirement)
 */
export const GHL_DEFAULT_SCOPES: readonly string[] = [
    'contacts.readonly',
    'contacts.write',
    'calendars.readonly',
    'calendars/events.readonly',
    'calendars/events.write',
    'opportunities.readonly',
    'opportunities.write',
    'oauth.write',
];

/**
 * Space-separated scope string for the OAuth URL. `GHL_SCOPES` (space or comma
 * separated) overrides the default if the Marketplace app is configured with a
 * different set, so the two can be kept in sync without a code change.
 */
export function getGhlScopes(env: Record<string, string | undefined> = process.env): string {
    const override = env.GHL_SCOPES?.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    return (override && override.length > 0 ? override : [...GHL_DEFAULT_SCOPES]).join(' ');
}
