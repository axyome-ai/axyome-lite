/**
 * The Activity tab's own figures (LD-3): prompts per local weekday and hour (heatmap) and this year's active days
 * (a GitHub-style calendar, 53 week columns × 7 weekday rows, Monday first). Each has a "Show as table" twin whose
 * numbers equal the cell titles. Levels are the quartile of the day among active days (0 = none).
 */
import type { YearCalendar } from '../usage/patterns';
import { WEEKDAY_SHORT } from '../usage/patterns';
import { figure, svg, table, titled } from './charts';
import { el } from './md-dom';

const CELL = 16;
const GAP = 2;
const LEFT = 34;
const TOP = 16;

/** Level 0-4 of a value against the grid's maximum. */
const levelOf = (v: number, max: number): number => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));

/** The heatmap's cells: wide (weekdays down, hours across) or, for a narrow sidebar (UX-1), tall (turned). */
function heatSvg(doc: Document, grid: readonly (readonly number[])[], tall: boolean): SVGElement {
    const max = Math.max(1, ...grid.flat());
    const step = CELL + GAP;
    const s = svg(doc, 'svg', { viewBox: `0 0 ${LEFT + (tall ? 7 : 24) * step} ${TOP + (tall ? 24 : 7) * step}`, class: `heatmap heatmap-${tall ? 'tall' : 'wide'}`, role: 'img', 'aria-label': 'Prompts by weekday and hour, local time' });
    const label = (along: boolean, i: number, text: string): void => {
        // The turned copy centres its weekday labels over their columns, so two-letter names never touch.
        const across: Record<string, string | number> = tall ? { x: LEFT + i * step + CELL / 2, y: 11, class: 'axis', 'text-anchor': 'middle' } : { x: LEFT + i * step, y: 11, class: 'axis' };
        s.appendChild(Object.assign(svg(doc, 'text', along ? across : { x: 0, y: TOP + i * step + 12, class: 'axis' }), { textContent: text }));
    };
    for (let h = 0; h < 24; h += 3) { label(!tall, h, tall ? `${String(h).padStart(2, '0')}h` : String(h)); }
    grid.forEach((row, d) => {
        label(tall, d, tall ? WEEKDAY_SHORT[d].slice(0, 2) : WEEKDAY_SHORT[d]);
        row.forEach((v, h) => {
            s.appendChild(titled(doc, svg(doc, 'rect', {
                x: LEFT + (tall ? d : h) * step, y: TOP + (tall ? h : d) * step, width: CELL, height: CELL, rx: 3,
                class: `heat l${levelOf(v, max)}`, 'data-v': v,
            }), `${WEEKDAY_SHORT[d]} ${String(h).padStart(2, '0')}:00: ${v} ${v === 1 ? 'prompt' : 'prompts'}`));
        });
    });
    return s;
}

/** DW-4: 7 × 24 cells with titles, and the table twin; UX-1 adds the turned copy a narrow sidebar shows instead. */
export function renderHeatmap(doc: Document, grid: readonly (readonly number[])[]): HTMLElement {
    const both = el(doc, 'div', 'heatmap-wrap');
    both.appendChild(heatSvg(doc, grid, false));
    both.appendChild(heatSvg(doc, grid, true));
    const twin = table(doc, ['', ...Array.from({ length: 24 }, (_, h) => String(h))], grid.map((row, d) => [WEEKDAY_SHORT[d], ...row]));
    return figure(doc, 'When you prompt (local time)', both, twin, 'Prompts in the selected period, by weekday and hour.');
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Monday-first weekday (0-6) of a YYYY-MM-DD date, independent of the time zone. */
function weekdayOf(date: string): number {
    return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** UX-1: the narrow calendar shows this many weeks, ending today. */
export const RECENT_WEEKS = 26;

/** One calendar SVG over `days` (week columns, weekday rows, month labels). */
function calendarSvg(doc: Document, days: YearCalendar['days'], cls: string, label: string): SVGElement {
    const first = days.length ? weekdayOf(days[0].date) : 0;
    const cols = Math.ceil((first + days.length) / 7);
    const C = 12;
    const W = LEFT + cols * (C + GAP);
    const H = TOP + 7 * (C + GAP);
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H}`, class: `calendar ${cls}`, role: 'img', 'aria-label': label });
    [0, 2, 4].forEach((d) => s.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: TOP + d * (C + GAP) + 10, class: 'axis' }), { textContent: WEEKDAY_SHORT[d] })));
    let lastMonth = -1;
    days.forEach((day, i) => {
        const k = first + i;
        const col = Math.floor(k / 7);
        const row = k % 7;
        const month = Number(day.date.slice(5, 7)) - 1;
        if (month !== lastMonth) {
            s.appendChild(Object.assign(svg(doc, 'text', { x: LEFT + col * (C + GAP), y: 11, class: 'axis' }), { textContent: MONTH_SHORT[month] }));
            lastMonth = month;
        }
        s.appendChild(titled(doc, svg(doc, 'rect', {
            x: LEFT + col * (C + GAP), y: TOP + row * (C + GAP), width: C, height: C, rx: 2,
            class: `heat l${day.level}`, 'data-date': day.date,
        }), `${day.date}: ${day.prompts} ${day.prompts === 1 ? 'prompt' : 'prompts'}`));
    });
    return s;
}

/**
 * DW-5: one cell per day of the year, by week column and weekday row, with the streaks and a table twin.
 * UX-1: a narrow sidebar shows the last 26 weeks to `today` (YYYY-MM-DD, local) instead, with "Show the whole year".
 */
export function renderCalendar(doc: Document, cal: YearCalendar, streak: { current: number; longest: number }, today?: string): HTMLElement {
    const label = `Active days in ${cal.year}`;
    let end = cal.days.length - 1;
    if (today) { const i = cal.days.findIndex((d) => d.date === today); if (i >= 0) { end = i; } }
    // From the Monday 25 weeks before today's week: exactly 26 week columns.
    const from = end >= 0 ? Math.max(0, end - weekdayOf(cal.days[end].date) - (RECENT_WEEKS - 1) * 7) : 0;
    const recentDays = cal.days.slice(from, end + 1);
    const wrap = el(doc, 'div', 'calendar-wrap');
    wrap.appendChild(calendarSvg(doc, cal.days, 'calendar-full', label));
    wrap.appendChild(calendarSvg(doc, recentDays, 'calendar-recent', `Active days, last ${RECENT_WEEKS} weeks`));
    const toggle = el(doc, 'button', 'link-button cal-toggle', 'Show the whole year');
    toggle.type = 'button';
    toggle.addEventListener('click', () => {
        const full = wrap.classList.toggle('show-full');
        toggle.textContent = full ? `Show the last ${RECENT_WEEKS} weeks` : 'Show the whole year';
    });
    wrap.appendChild(toggle);
    const active = cal.days.filter((d) => d.prompts > 0);
    const twin = table(doc, ['Date', 'Prompts'], active.map((d) => [d.date, d.prompts]));
    const note = `${cal.activeDays} active ${cal.activeDays === 1 ? 'day' : 'days'} in ${cal.year} · streak ${streak.current}, longest ${streak.longest}`;
    return figure(doc, `${cal.year}: active days`, wrap, twin, note);
}
