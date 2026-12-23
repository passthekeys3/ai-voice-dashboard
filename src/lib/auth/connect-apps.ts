import type { ConnectApp } from './connect-flow';

/** Each app's sign-in details. The start and finish routes must agree on these. */
const app = (env: string, path: string, rest: Pick<ConnectApp, 'key' | 'label'> & Partial<ConnectApp>): ConnectApp => ({
    clientId: process.env[`${env}_CLIENT_ID`],
    clientSecret: process.env[`${env}_CLIENT_SECRET`],
    redirectUri: process.env[`${env}_REDIRECT_URI`] || `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/${path}/callback`,
    home: '/settings',
    perClient: true,
    ...rest,
});

export const calendly = () => app('CALENDLY', 'calendly', { key: 'calendly', label: 'Calendly' });
export const ghl = () => app('GHL', 'crm', { key: 'ghl', label: 'GHL' });
export const hubspot = () => app('HUBSPOT', 'hubspot', { key: 'hubspot', label: 'HubSpot' });
export const slack = () => app('SLACK', 'slack', { key: 'slack', label: 'Slack' });
export const googleCalendar = () => app('GOOGLE', 'google-calendar', { key: 'google_calendar', label: 'Google Calendar', home: '/integrations', perClient: false });
