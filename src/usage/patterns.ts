/**
 * Activity patterns for the Activity and Home tabs (LD-2, LD-3): the hour × weekday heatmap, the year calendar and the
 * active-day streaks. Pure: inputs are prompt counts per UTC hour, so a time-zone change needs no rescan.
 * `offsetMin` is minutes east of UTC (tests); without it this machine's zone is used.
 */
/** Monday first, as the mockups (M-L2). */
export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Local weekday (0 = Monday) and hour of a UTC hour `YYYY-MM-DDTHH`. */
export function localWeekdayHour(hour: string, offsetMin?: number): { weekday: number; hour: number } {
    const ms = Date.parse(`${hour}:00:00Z`);
    if (offsetMin === undefined) {
        const d = new Date(ms);
        return { weekday: (d.getDay() + 6) % 7, hour: d.getHours() };
    }
    const d = new Date(ms + offsetMin * 60_000);
    return { weekday: (d.getUTCDay() + 6) % 7, hour: d.getUTCHours() };
}

/** Prompts per local weekday (rows, Monday first) and hour (columns): 7 × 24. */
export function hourWeekdayGrid(promptsByHour: Iterable<[string, number]>, offsetMin?: number): number[][] {
    const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
    for (const [hour, n] of promptsByHour) {
        if (n <= 0) { continue; }
        const w = localWeekdayHour(hour, offsetMin);
        grid[w.weekday][w.hour] += n;
    }
    return grid;
}

export interface CalendarDay { date: string; prompts: number; level: 0 | 1 | 2 | 3 | 4 }
export interface YearCalendar { year: number; days: CalendarDay[]; activeDays: number; prompts: number }

const pad = (n: number): string => String(n).padStart(2, '0');

/** The local date (YYYY-MM-DD) of a UTC hour; the same rule as aggregate.ts `localDayOfHour` (no import cycle). */
export function localDateOfHour(hour: string, offsetMin?: number): string {
    const ms = Date.parse(`${hour}:00:00Z`);
    if (offsetMin === undefined) { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    return new Date(ms + offsetMin * 60_000).toISOString().slice(0, 10);
}

/** The local days of `year` with their prompts (from `promptsByHour`); level 1-4 = the quartile among active days. */
export function yearCalendar(promptsByHour: Iterable<[string, number]>, year: number, offsetMin?: number): YearCalendar {
    const perDay = new Map<string, number>();
    for (const [hour, n] of promptsByHour) {
        if (n <= 0) { continue; }
        const day = localDateOfHour(hour, offsetMin);
        if (!day.startsWith(`${year}-`)) { continue; }
        perDay.set(day, (perDay.get(day) ?? 0) + n);
    }
    const values = [...perDay.values()].sort((a, b) => a - b);
    const q = (p: number): number => values[Math.min(values.length - 1, Math.floor(p * values.length))] ?? 0;
    const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
    const levelOf = (n: number): CalendarDay['level'] => (n <= 0 ? 0 : n <= q1 ? 1 : n <= q2 ? 2 : n <= q3 ? 3 : 4);
    const days: CalendarDay[] = [];
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let prompts = 0;
    lengths.forEach((len, m) => {
        for (let d = 1; d <= len; d++) {
            const date = `${year}-${pad(m + 1)}-${pad(d)}`;
            const n = perDay.get(date) ?? 0;
            prompts += n;
            days.push({ date, prompts: n, level: levelOf(n) });
        }
    });
    return { year, days, activeDays: perDay.size, prompts };
}

/** The day before a `YYYY-MM-DD` date. */
export function previousDate(date: string): string {
    const t = Date.parse(`${date}T12:00:00Z`) - 24 * 3600 * 1000;
    return new Date(t).toISOString().slice(0, 10);
}

/**
 * Days in a row with at least one prompt. `current` ends today, or yesterday when today has no prompt yet (the day is
 * not over); a missing day resets it. `longest` is over all the days given.
 */
export function activeDayStreaks(activeDates: Iterable<string>, today: string): { current: number; longest: number } {
    const set = new Set(activeDates);
    if (set.size === 0) { return { current: 0, longest: 0 }; }
    let longest = 0;
    for (const d of set) {
        if (set.has(previousDate(d))) { continue; }
        let n = 0;
        for (let x = d; set.has(x); x = nextDate(x)) { n += 1; }
        longest = Math.max(longest, n);
    }
    let current = 0;
    for (let x = set.has(today) ? today : previousDate(today); set.has(x); x = previousDate(x)) { current += 1; }
    return { current, longest };
}

export function nextDate(date: string): string {
    const t = Date.parse(`${date}T12:00:00Z`) + 24 * 3600 * 1000;
    return new Date(t).toISOString().slice(0, 10);
}
