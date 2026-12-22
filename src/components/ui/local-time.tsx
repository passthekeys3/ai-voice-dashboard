'use client';

import { useSyncExternalStore } from 'react';
import { formatTime } from '@/lib/format/local-time';

const subscribe = () => () => {};

interface LocalTimeProps {
    iso: string | null | undefined;
    dateOnly?: boolean;
}

/**
 * A time in the viewer's own timezone. The server cannot know it, so the
 * server render and hydration show UTC (labelled), then the browser swaps in
 * local time.
 */
export function LocalTime({ iso, dateOnly }: LocalTimeProps) {
    const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
    const text = formatTime(iso, inBrowser ? { dateOnly } : { dateOnly, timeZone: 'UTC', locale: 'en-US' });
    if (!iso || text === null) return <>—</>;
    return <time dateTime={iso}>{inBrowser ? text : `${text} UTC`}</time>;
}
