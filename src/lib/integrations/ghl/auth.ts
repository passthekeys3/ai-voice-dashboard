import { tokenKeeper } from '../crm-token';
import { GHL_API_BASE } from './shared';

export const getValidAccessToken = tokenKeeper({
    key: 'ghl',
    label: 'GHL',
    env: 'GHL',
    url: `${GHL_API_BASE}/oauth/token`,
    extra: { user_type: 'Location' },
});
