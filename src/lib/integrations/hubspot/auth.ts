import { tokenKeeper } from '../crm-token';

export const getValidAccessToken = tokenKeeper({
    key: 'hubspot',
    label: 'HubSpot',
    env: 'HUBSPOT',
    // The sign-in address, not the CRM API's
    url: 'https://api.hubapi.com/oauth/v3/token',
});
