'use client';

import { useEffect } from 'react';
import { toast } from '@/lib/toast';

/**
 * The OAuth callbacks redirect back to Settings (or a client page) with
 * `?ghl=connected`, `?hubspot=error&message=...` and so on. Show that result
 * as a toast on the page's integrations tab, then clean the params out of the URL.
 */
const PROVIDERS: Record<string, string> = {
    ghl: 'HighLevel',
    hubspot: 'HubSpot',
    google_calendar: 'Google Calendar',
    calendly: 'Calendly',
    slack: 'Slack',
};

export function OAuthResultToast() {
    useEffect(() => {
        const url = new URL(window.location.href);
        const message = url.searchParams.get('message');
        let handled = false;

        for (const [param, label] of Object.entries(PROVIDERS)) {
            const result = url.searchParams.get(param);
            if (!result) continue;
            if (result === 'connected') toast.success(`${label} connected`);
            else if (result === 'disconnected') toast.success(`${label} disconnected`);
            else if (result === 'error') toast.error(message ? `${label}: ${message}` : `Couldn't connect ${label}`);
            else continue;
            url.searchParams.delete(param);
            handled = true;
        }

        if (handled) {
            url.searchParams.delete('message');
            url.searchParams.set('tab', 'integrations');
            window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
    }, []);

    return null;
}
