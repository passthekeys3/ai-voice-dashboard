/** The app credentials each OAuth connection needs. Without them its Connect button only leads to an error. */
const REQUIRED_ENV: Record<string, string[]> = {
    ghl: ['GHL_CLIENT_ID', 'GHL_CLIENT_SECRET'],
    hubspot: ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
    google_calendar: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    calendly: ['CALENDLY_CLIENT_ID', 'CALENDLY_CLIENT_SECRET'],
    slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
};

/** Integrations nobody can connect yet on this deployment. Server only. */
export function unavailableIntegrations(): string[] {
    return Object.keys(REQUIRED_ENV).filter((key) => REQUIRED_ENV[key].some((name) => !process.env[name]));
}
