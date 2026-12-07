/** PT-1…PT-4: the heatmap grid, the year calendar and the active-day streaks. Fixed offsets, no machine zone. */
import { describe, expect, it } from 'vitest';
import { activeDayStreaks, hourWeekdayGrid, yearCalendar } from '../src/usage/patterns';

const sum = (g: number[][]): number => g.flat().reduce((a, b) => a + b, 0);

describe('hourWeekdayGrid', () => {
    it('PT-1 UTC hours across midnight land on the local weekday and hour for UTC-5 and UTC+9', () => {
        // 2026-11-20 is a Friday; 2026-11-22 a Sunday. Weekday 0 = Monday.
        const hours: [string, number][] = [['2026-11-20T03', 2], ['2026-11-20T15', 3], ['2026-11-22T23', 1], ['2026-11-21T10', 0]];
        const west = hourWeekdayGrid(hours, -300);
        expect(west).toHaveLength(7);
        expect(west.every((r) => r.length === 24)).toBe(true);
        expect(west[3][22]).toBe(2); // Thursday 22:00
        expect(west[4][10]).toBe(3); // Friday 10:00
        expect(west[6][18]).toBe(1); // Sunday 18:00
        expect(sum(west)).toBe(6);
        const east = hourWeekdayGrid(hours, 540);
        expect(east[4][12]).toBe(2); // Friday 12:00
        expect(east[5][0]).toBe(3); // Saturday 00:00
        expect(east[0][8]).toBe(1); // Monday 08:00
        expect(sum(east)).toBe(6);
    });
});

describe('yearCalendar', () => {
    it('PT-2 3 active days: 365 cells, 3 non-zero, quartile levels, the 31 Dec prompt on its local date', () => {
        const hours: [string, number][] = [
            ['2026-03-01T15', 4], ['2026-07-04T12', 1],
            ['2027-01-01T03', 2], // 31 Dec 2026, 22:00 at UTC-5
            ['2025-12-31T12', 9], // another year
        ];
        const c = yearCalendar(hours, 2026, -300);
        expect(c.days).toHaveLength(365);
        expect(c.days[0].date).toBe('2026-01-01');
        expect(c.days.at(-1)).toEqual({ date: '2026-12-31', prompts: 2, level: 2 });
        const active = c.days.filter((d) => d.prompts > 0);
        expect(active.map((d) => [d.date, d.prompts, d.level])).toEqual([['2026-03-01', 4, 3], ['2026-07-04', 1, 1], ['2026-12-31', 2, 2]]);
        expect(c.activeDays).toBe(3);
        expect(c.prompts).toBe(7);
        expect(c.days.filter((d) => d.prompts === 0).every((d) => d.level === 0)).toBe(true);
        expect(yearCalendar([], 2028, 0).days).toHaveLength(366);
    });
});

describe('activeDayStreaks', () => {
    it('PT-3 ending today; ending yesterday (today not over); a gap resets current; longest is kept', () => {
        expect(activeDayStreaks(['2026-11-18', '2026-11-19', '2026-11-20'], '2026-11-20')).toEqual({ current: 3, longest: 3 });
        expect(activeDayStreaks(['2026-11-18', '2026-11-19'], '2026-11-20')).toEqual({ current: 2, longest: 2 });
        expect(activeDayStreaks(['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-18'], '2026-11-20')).toEqual({ current: 0, longest: 4 });
        expect(activeDayStreaks(['2026-11-15', '2026-11-16', '2026-11-18', '2026-11-19', '2026-11-20'], '2026-11-20')).toEqual({ current: 3, longest: 3 });
        expect(activeDayStreaks(['2026-10-30', '2026-10-31', '2026-11-01'], '2026-11-01')).toEqual({ current: 3, longest: 3 });
    });

    it('PT-4 no activity: {current: 0, longest: 0}', () => {
        expect(activeDayStreaks([], '2026-11-20')).toEqual({ current: 0, longest: 0 });
    });
});
