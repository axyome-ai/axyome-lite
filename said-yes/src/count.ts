/** How many replies of the last days only said go ahead. `Count` holds numbers and dates, never text. */
import type { Reply } from './replies';
import { isGoAhead, ownText } from './rule';

export interface Count {
    /** Local dates, YYYY-MM-DD; both are included. */
    from: string;
    to: string;
    days: number;
    goAheads: number;
    replies: number;
    bestDay: { date: string; count: number } | null;
}

/** The local date of a time, YYYY-MM-DD. */
export function localDay(ms: number): string {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local midnight at the start of a window of `days` days that ends today. */
export function windowStart(now: number, days: number): number {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (days - 1)).getTime();
}

/** The replies of the window with words of their own (not only a pasted block's instructions). */
export function inWindow(replies: readonly Reply[], now: number, days: number): Reply[] {
    const start = windowStart(now, days);
    return replies.filter((r) => {
        const t = Date.parse(r.at);
        return t >= start && t <= now && ownText(r.text) !== '';
    });
}

export function countGoAheads(replies: readonly Reply[], now: number, days: number): Count {
    const recent = inWindow(replies, now, days);
    const perDay = new Map<string, number>();
    let goAheads = 0;
    for (const r of recent) {
        if (!isGoAhead(r.text)) { continue; }
        goAheads++;
        const day = localDay(Date.parse(r.at));
        perDay.set(day, (perDay.get(day) ?? 0) + 1);
    }
    let bestDay: Count['bestDay'] = null;
    for (const [date, count] of perDay) {
        if (!bestDay || count > bestDay.count || (count === bestDay.count && date > bestDay.date)) { bestDay = { date, count }; }
    }
    return { from: localDay(windowStart(now, days)), to: localDay(now), days, goAheads, replies: recent.length, bestDay };
}
