export interface FormatTimeOptions {
    dateOnly?: boolean;
    /** Defaults to the runtime's own zone and locale (the viewer's, in a browser) */
    timeZone?: string;
    locale?: string;
}

/** Format an ISO timestamp; null if it is missing or unparseable. */
export function formatTime(iso: string | null | undefined, { dateOnly, timeZone, locale }: FormatTimeOptions = {}): string | null {
    if (!iso) return null;
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return dateOnly
        ? date.toLocaleDateString(locale, { timeZone })
        : date.toLocaleString(locale, { timeZone });
}
