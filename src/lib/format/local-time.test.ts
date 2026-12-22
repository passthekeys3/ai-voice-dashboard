import { describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocalTime } from '@/components/ui/local-time';
import { formatTime } from './local-time';

const iso = '2026-12-20T02:34:51Z';

describe('formatTime', () => {
    it('uses the given timezone', () => {
        const options = { timeZone: 'America/New_York', locale: 'en-US' };
        expect(formatTime(iso, options)).toBe('12/19/2026, 9:34:51 PM');
        expect(formatTime(iso, { ...options, dateOnly: true })).toBe('12/19/2026');
    });

    it('returns null for missing or invalid dates', () => {
        expect(formatTime(null)).toBeNull();
        expect(formatTime(undefined)).toBeNull();
        expect(formatTime('not a date')).toBeNull();
    });
});

describe('LocalTime server render', () => {
    it('shows UTC, marked as such', () => {
        expect(renderToStaticMarkup(createElement(LocalTime, { iso })))
            .toBe(`<time dateTime="${iso}">12/20/2026, 2:34:51 AM UTC</time>`);
        expect(renderToStaticMarkup(createElement(LocalTime, { iso, dateOnly: true })))
            .toBe(`<time dateTime="${iso}">12/20/2026 UTC</time>`);
    });

    it('does not throw on bad input', () => {
        expect(renderToStaticMarkup(createElement(LocalTime, { iso: null }))).toBe('—');
        expect(renderToStaticMarkup(createElement(LocalTime, { iso: 'nope' }))).toBe('—');
    });
});
