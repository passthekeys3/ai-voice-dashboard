import { describe, it, expect } from 'vitest';
import { isInSendWindow, previousMonthPeriod } from './period';

describe('previousMonthPeriod', () => {
    it('covers the previous calendar month in UTC', () => {
        const p = previousMonthPeriod(new Date('2026-12-02T15:00:00Z'));
        expect(p.start.toISOString()).toBe('2026-11-01T00:00:00.000Z');
        expect(p.end.toISOString()).toBe('2026-12-01T00:00:00.000Z');
        expect(p.prevStart.toISOString()).toBe('2026-10-01T00:00:00.000Z');
        expect(p.label).toBe('November 2026');
        expect(p.periodStart).toBe('2026-11-01');
        expect(p.prevMonthName).toBe('October');
    });

    it('rolls back into December of the prior year in January', () => {
        const p = previousMonthPeriod(new Date('2027-01-03T10:00:00Z'));
        expect(p.start.toISOString()).toBe('2026-12-01T00:00:00.000Z');
        expect(p.end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
        expect(p.prevStart.toISOString()).toBe('2026-11-01T00:00:00.000Z');
        expect(p.label).toBe('December 2026');
        expect(p.periodStart).toBe('2026-12-01');
    });

    it('handles February after January, and March (short previous month)', () => {
        const feb = previousMonthPeriod(new Date('2027-02-01T00:00:00Z'));
        expect(feb.label).toBe('January 2027');
        expect(feb.prevStart.toISOString()).toBe('2026-12-01T00:00:00.000Z');
        const mar = previousMonthPeriod(new Date('2027-03-05T23:59:59Z'));
        expect(mar.end.toISOString()).toBe('2027-03-01T00:00:00.000Z');
        expect(mar.label).toBe('February 2027');
    });

    it('uses UTC even when local time is still the previous month', () => {
        // 23:30 on Dec 31 UTC is already January somewhere east, but the UTC month is still December
        const p = previousMonthPeriod(new Date('2026-12-31T23:30:00Z'));
        expect(p.label).toBe('November 2026');
    });
});

describe('isInSendWindow', () => {
    it('is open on days 1 to 5 (UTC)', () => {
        for (const d of [1, 2, 3, 4, 5]) {
            expect(isInSendWindow(new Date(Date.UTC(2026, 11, d, 15)))).toBe(true);
        }
    });

    it('is closed from day 6', () => {
        expect(isInSendWindow(new Date('2026-12-06T00:00:00Z'))).toBe(false);
        expect(isInSendWindow(new Date('2026-12-20T15:00:00Z'))).toBe(false);
        expect(isInSendWindow(new Date('2026-12-31T23:59:59Z'))).toBe(false);
    });
});
