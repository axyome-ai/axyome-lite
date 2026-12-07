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

/** DW-4: 7 × 24 cells with titles, and the table twin. */
export function renderHeatmap(doc: Document, grid: readonly (readonly number[])[]): HTMLElement {
    const max = Math.max(1, ...grid.flat());
    const W = LEFT + 24 * (CELL + GAP);
    const H = TOP + 7 * (CELL + GAP);
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H}`, class: 'heatmap', role: 'img', 'aria-label': 'Prompts by weekday and hour, local time' });
    for (let h = 0; h < 24; h += 3) {
        s.appendChild(Object.assign(svg(doc, 'text', { x: LEFT + h * (CELL + GAP), y: 11, class: 'axis' }), { textContent: String(h) }));
    }
    grid.forEach((row, d) => {
        s.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: TOP + d * (CELL + GAP) + 12, class: 'axis' }), { textContent: WEEKDAY_SHORT[d] }));
        row.forEach((v, h) => {
            s.appendChild(titled(doc, svg(doc, 'rect', {
                x: LEFT + h * (CELL + GAP), y: TOP + d * (CELL + GAP), width: CELL, height: CELL, rx: 3,
                class: `heat l${levelOf(v, max)}`, 'data-v': v,
            }), `${WEEKDAY_SHORT[d]} ${String(h).padStart(2, '0')}:00: ${v} ${v === 1 ? 'prompt' : 'prompts'}`));
        });
    });
    const twin = table(doc, ['', ...Array.from({ length: 24 }, (_, h) => String(h))], grid.map((row, d) => [WEEKDAY_SHORT[d], ...row]));
    return figure(doc, 'When you prompt (local time)', s, twin, 'Prompts in the selected period, by weekday and hour.');
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Monday-first weekday (0-6) of a YYYY-MM-DD date, independent of the time zone. */
function weekdayOf(date: string): number {
    return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** DW-5: one cell per day of the year, by week column and weekday row, with the streaks and a table twin. */
export function renderCalendar(doc: Document, cal: YearCalendar, streak: { current: number; longest: number }): HTMLElement {
    const first = cal.days.length ? weekdayOf(cal.days[0].date) : 0;
    const cols = Math.ceil((first + cal.days.length) / 7);
    const C = 12;
    const W = LEFT + cols * (C + GAP);
    const H = TOP + 7 * (C + GAP);
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H}`, class: 'calendar', role: 'img', 'aria-label': `Active days in ${cal.year}` });
    [0, 2, 4].forEach((d) => s.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: TOP + d * (C + GAP) + 10, class: 'axis' }), { textContent: WEEKDAY_SHORT[d] })));
    let lastMonth = -1;
    cal.days.forEach((day, i) => {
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
    const active = cal.days.filter((d) => d.prompts > 0);
    const twin = table(doc, ['Date', 'Prompts'], active.map((d) => [d.date, d.prompts]));
    const note = `${cal.activeDays} active ${cal.activeDays === 1 ? 'day' : 'days'} in ${cal.year} · streak ${streak.current}, longest ${streak.longest}`;
    const wrap = el(doc, 'div', 'calendar-wrap');
    wrap.appendChild(s);
    return figure(doc, `${cal.year}: active days`, wrap, twin, note);
}
