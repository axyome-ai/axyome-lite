/**
 * File summaries → the dashboard's figures for one period. Pure: no file access, no clock unless given.
 * Local days are built from UTC hours, so a time-zone change needs no rescan.
 * 0.4.0 adds Home (today, yesterday, this week and last week), the heatmap, the year calendar, the
 * streaks, Copilot credits this month, the files touched by AI and a 30-day sparkline per project.
 */
import { ASSISTANTS, type Assistant } from '../model';
import type { CodexLimits } from './codex-limits';
import { splitEditKey, topFiles, type TopFile } from './files-touched';
import { activeDayStreaks, hourWeekdayGrid, yearCalendar, type YearCalendar } from './patterns';
import { splitToolKey, type FileSummary, type HourRow } from './summary';

export type Period = 'today' | 7 | 30 | 90 | 'all';
export const PERIODS: readonly Period[] = ['today', 7, 30, 90, 'all'];
const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;

export interface Range { from: number | null; to: number; prevFrom: number | null; prevTo: number | null; label: string }

const startOfLocalDay = (ms: number, offsetMin?: number): number => {
    if (offsetMin === undefined) { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
    const shifted = ms + offsetMin * 60_000;
    return shifted - (((shifted % DAY) + DAY) % DAY) - offsetMin * 60_000;
};
const addLocalDays = (dayStart: number, n: number, offsetMin?: number): number => {
    if (offsetMin === undefined) { const d = new Date(dayStart); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); }
    return dayStart + n * DAY;
};

/** The period's [from, to) and the previous period of the same length (none for 'all'). */
export function periodRange(period: Period, now: number, offsetMin?: number): Range {
    const today = startOfLocalDay(now, offsetMin);
    if (period === 'all') { return { from: null, to: now, prevFrom: null, prevTo: null, label: 'All time' }; }
    if (period === 'today') {
        const prevFrom = addLocalDays(today, -1, offsetMin);
        return { from: today, to: now, prevFrom, prevTo: prevFrom + (now - today), label: 'Today' };
    }
    const from = addLocalDays(today, -(period - 1), offsetMin);
    return { from, to: now, prevFrom: addLocalDays(from, -period, offsetMin), prevTo: from, label: `Last ${period} days` };
}

const pad = (n: number): string => String(n).padStart(2, '0');

function dayKey(ms: number, offsetMin?: number): string {
    if (offsetMin === undefined) { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
    return new Date(ms + offsetMin * 60_000).toISOString().slice(0, 10);
}

/** The local date (YYYY-MM-DD) of a UTC hour `YYYY-MM-DDTHH`; `offsetMin` east of UTC, else this machine's zone. */
export function localDayOfHour(hour: string, offsetMin?: number): string {
    return dayKey(Date.parse(`${hour}:00:00Z`), offsetMin);
}

export interface TokenSplit { input: number; output: number; cacheRead: number; cacheWrite: number; total: number; requests: number }
export type Delta = number | 'new' | null;
export interface Tiles { prompts: number; requests: number; toolCalls: number; activeDays: number; tokens: number; credits: number | null }

export interface UsageData {
    period: Period;
    label: string;
    from: string | null;
    to: string;
    assistants: Assistant[];
    tiles: Tiles;
    deltas: Record<keyof Tiles, Delta>;
    perDay: { date: string; copilot: number; claude: number; codex: number; toolCalls: number }[];
    byAssistant: Record<Assistant, TokenSplit | null>;
    models: { assistant: Assistant; model: string; requests: number; input: number; output: number; cacheRead: number; cacheWrite: number; total: number; cacheHit: number | null; credits: number | null }[];
    projects: { project: string; chats: number; prompts: number; tokens: number; credits: number | null; lastActive: string }[];
    topChats: { id: string; assistant: Assistant; title?: string; project?: string; tokens: number; credits: number | null }[];
    topBy: 'tokens' | 'credits';
    tools: { assistant: Assistant; name: string; calls: number; errors: number | null; failurePct: number | null }[];
    codexLimits?: CodexLimits;
    coverage: string[];
    chats: number;
    /** The project filter applied, if any. */
    project?: string;
    /** Prompts per local weekday (Monday first) × hour, in the period. */
    heatmap: number[][];
    /** The local days of this year (all data, not the period). */
    calendar: YearCalendar;
    /** Active-day streaks over all data. */
    streak: { current: number; longest: number };
    /** Copilot credits per local day of this calendar month, to today. */
    creditsMonth: { date: string; credits: number }[];
    /** The files edited most in the period (LD-6); `path` is for display. */
    topFiles: TopFile[];
    /** The absolute paths of `topFiles`, same order: kept by the host for `openFile`, never sent to the page. */
    topFilePaths: string[];
    /** Prompts per local day for the last 30 days, per project (oldest first). */
    projectSpark: Record<string, number[]>;
    home: HomeFigures;
}

export interface DayFigures { prompts: number; tokens: number; credits: number | null }
export interface HomeFigures {
    today: Tiles;
    /** The whole of yesterday. */
    yesterday: Tiles;
    /** The last 7 days and the 7 before. */
    week: Tiles;
    lastWeek: Tiles;
    /** Prompts per local day, last 14 days, oldest first. */
    spark14: number[];
    /** Today per assistant (status-bar tooltip). */
    todayBy: Record<Assistant, DayFigures>;
}

export interface AggregateOptions {
    period: Period;
    now: number;
    assistants?: readonly Assistant[];
    /** Only chats of this project folder (`(no project)` for none). */
    project?: string;
    offsetMin?: number;
    titleOf?: (id: string) => string | undefined;
    /** Open workspace folders: files under them are shown relative and can be opened (LD-6). */
    workspaceFolders?: readonly string[];
    /** The home folder, shown as `~` in paths outside the workspace folders. */
    home?: string;
}

const tokensOf = (r: HourRow): number => r.input + r.output + r.cacheRead + r.cacheWrite;
const hourMs = (hour: string): number => Date.parse(`${hour}:00:00Z`);
const NO_PROJECT = '(no project)';

function inRange(hour: string, from: number | null, to: number): boolean {
    const t = hourMs(hour);
    return (from === null || t + HOUR > from) && t < to;
}

export function tilesOf(files: readonly FileSummary[], from: number | null, to: number, offsetMin?: number): Tiles {
    const t: Tiles = { prompts: 0, requests: 0, toolCalls: 0, activeDays: 0, tokens: 0, credits: null };
    const days = new Set<string>();
    for (const f of files) {
        for (const r of f.hours) {
            if (!inRange(r.hour, from, to)) { continue; }
            t.prompts += r.prompts;
            t.requests += r.requests;
            t.toolCalls += r.toolCalls;
            t.tokens += tokensOf(r);
            if (r.credits !== null) { t.credits = (t.credits ?? 0) + r.credits; }
            if (r.prompts > 0) { days.add(localDayOfHour(r.hour, offsetMin)); }
        }
    }
    t.activeDays = days.size;
    return t;
}

function delta(cur: number | null, prev: number | null, hasPrev: boolean): Delta {
    if (!hasPrev || cur === null) { return null; }
    const p = prev ?? 0;
    if (p === 0) { return cur === 0 ? 0 : 'new'; }
    return Math.round(((cur - p) / p) * 100);
}

export function aggregateUsage(all: readonly FileSummary[], opts: AggregateOptions): UsageData {
    const assistants = (opts.assistants && opts.assistants.length ? ASSISTANTS.filter((a) => opts.assistants?.includes(a)) : [...ASSISTANTS]);
    const files = all.filter((f) => assistants.includes(f.assistant) && (opts.project === undefined || (f.project ?? NO_PROJECT) === opts.project));
    const r = periodRange(opts.period, opts.now, opts.offsetMin);
    const tiles = tilesOf(files, r.from, r.to, opts.offsetMin);
    const hasPrev = r.prevFrom !== null && r.prevTo !== null;
    const prev = hasPrev ? tilesOf(files, r.prevFrom, r.prevTo as number, opts.offsetMin) : undefined;
    const deltas = Object.fromEntries((Object.keys(tiles) as (keyof Tiles)[]).map((k) => [k, delta(tiles[k], prev ? prev[k] : null, hasPrev)])) as Record<keyof Tiles, Delta>;

    // Days, models, projects, chats, tools.
    const perDayMap = new Map<string, { copilot: number; claude: number; codex: number; toolCalls: number }>();
    const models = new Map<string, UsageData['models'][number]>();
    const projects = new Map<string, { chats: Set<string>; prompts: number; tokens: number; credits: number | null; last: number }>();
    const chats = new Map<string, { id: string; assistant: Assistant; project?: string; tokens: number; credits: number | null }>();
    const tools = new Map<string, { assistant: Assistant; name: string; calls: number; errors: number | null }>();
    const byAssistant = Object.fromEntries(ASSISTANTS.map((a) => [a, null])) as Record<Assistant, TokenSplit | null>;
    for (const a of assistants) { if (all.some((f) => f.assistant === a)) { byAssistant[a] = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0 }; } }
    let firstHour: string | undefined;
    let codexLimits: CodexLimits | undefined;
    const copilotChats = new Set<string>();
    const copilotCredited = new Set<string>();
    let skippedLarge = 0;
    let unreadable = 0;

    for (const f of files) {
        if (f.skipped === 'too-large') { skippedLarge += 1; continue; }
        if (f.skipped === 'unreadable') { unreadable += 1; continue; }
        if (f.assistant === 'codex' && f.codexLimits && (!codexLimits || f.codexLimits.at > codexLimits.at)) { codexLimits = f.codexLimits; }
        let active = false;
        for (const row of f.hours) {
            if (!inRange(row.hour, r.from, r.to)) { continue; }
            active = true;
            if (!firstHour || row.hour < firstHour) { firstHour = row.hour; }
            const day = localDayOfHour(row.hour, opts.offsetMin);
            const d = perDayMap.get(day) ?? { copilot: 0, claude: 0, codex: 0, toolCalls: 0 };
            d[f.assistant] += row.prompts;
            d.toolCalls += row.toolCalls;
            perDayMap.set(day, d);
            const tk = tokensOf(row);
            const s = byAssistant[f.assistant];
            if (s) { s.input += row.input; s.output += row.output; s.cacheRead += row.cacheRead; s.cacheWrite += row.cacheWrite; s.total += tk; s.requests += row.requests; }
            if (row.model && (row.requests > 0 || tk > 0)) {
                const key = `${f.assistant}|${row.model}`;
                const m = models.get(key) ?? { assistant: f.assistant, model: row.model, requests: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, cacheHit: null, credits: null };
                m.requests += row.requests; m.input += row.input; m.output += row.output; m.cacheRead += row.cacheRead; m.cacheWrite += row.cacheWrite; m.total += tk;
                if (row.credits !== null) { m.credits = (m.credits ?? 0) + row.credits; }
                models.set(key, m);
            }
            const pname = f.project ?? NO_PROJECT;
            const p = projects.get(pname) ?? { chats: new Set<string>(), prompts: 0, tokens: 0, credits: null, last: 0 };
            p.chats.add(f.id);
            p.prompts += row.prompts;
            p.tokens += tk;
            if (row.credits !== null) { p.credits = (p.credits ?? 0) + row.credits; }
            p.last = Math.max(p.last, hourMs(row.hour));
            projects.set(pname, p);
            const c = chats.get(f.id) ?? { id: f.id, assistant: f.assistant, project: f.project, tokens: 0, credits: null };
            c.tokens += tk;
            if (row.credits !== null) { c.credits = (c.credits ?? 0) + row.credits; }
            if (!c.project && f.project) { c.project = f.project; }
            chats.set(f.id, c);
            if (f.assistant === 'copilot' && row.creditRequests > 0) { copilotCredited.add(f.id); }
        }
        for (const [key, t] of Object.entries(f.tools)) {
            const { hour, name } = splitToolKey(key);
            if (!inRange(hour, r.from, r.to)) { continue; }
            const k = `${f.assistant}|${name}`;
            const x = tools.get(k) ?? { assistant: f.assistant, name, calls: 0, errors: f.assistant === 'claude' ? 0 : null };
            x.calls += t.calls;
            if (t.errors !== null && x.errors !== null) { x.errors += t.errors; }
            tools.set(k, x);
        }
        if (active && f.assistant === 'copilot') { copilotChats.add(f.id); }
    }

    // One column per local day of the period (from the first active day for 'all').
    const perDay: UsageData['perDay'] = [];
    const startDay = r.from !== null ? r.from : firstHour ? startOfLocalDay(hourMs(firstHour), opts.offsetMin) : startOfLocalDay(opts.now, opts.offsetMin);
    for (let d = startOfLocalDay(startDay, opts.offsetMin), n = 0; d <= opts.now && n < 800; d = addLocalDays(d, 1, opts.offsetMin), n++) {
        const key = dayKey(d + 12 * HOUR, opts.offsetMin);
        perDay.push({ date: key, ...(perDayMap.get(key) ?? { copilot: 0, claude: 0, codex: 0, toolCalls: 0 }) });
    }

    const modelRows = [...models.values()].map((m) => ({ ...m, cacheHit: m.assistant === 'copilot' || m.input + m.cacheRead === 0 ? null : m.cacheRead / (m.input + m.cacheRead) }))
        .sort((a, b) => b.total - a.total || b.requests - a.requests || a.model.localeCompare(b.model));
    const projectRows = [...projects.entries()].map(([project, p]) => ({ project, chats: p.chats.size, prompts: p.prompts, tokens: p.tokens, credits: p.credits, lastActive: new Date(p.last).toISOString() }))
        .sort((a, b) => b.tokens - a.tokens || b.prompts - a.prompts || a.project.localeCompare(b.project));
    const topBy: UsageData['topBy'] = assistants.length === 1 && assistants[0] === 'copilot' ? 'credits' : 'tokens';
    const topChats = [...chats.values()]
        .filter((c) => (topBy === 'credits' ? (c.credits ?? 0) > 0 : c.tokens > 0))
        .sort((a, b) => (topBy === 'credits' ? (b.credits ?? 0) - (a.credits ?? 0) : b.tokens - a.tokens) || a.id.localeCompare(b.id))
        .slice(0, 10)
        .map((c) => { const title = opts.titleOf?.(c.id); return title ? { ...c, title } : c; });
    const toolRows: UsageData['tools'] = [];
    for (const a of assistants) {
        toolRows.push(...[...tools.values()].filter((t) => t.assistant === a).sort((x, y) => y.calls - x.calls || x.name.localeCompare(y.name)).slice(0, 10)
            .map((t) => ({ ...t, failurePct: t.errors === null || t.calls === 0 ? null : Math.round((t.errors / t.calls) * 1000) / 10 })));
    }

    const coverage: string[] = [];
    if (assistants.includes('copilot') && copilotChats.size > 0) {
        coverage.push(`Copilot credits found in ${copilotCredited.size} of ${copilotChats.size} chats in this period; older Copilot chats did not record them.`);
    }
    if (assistants.includes('codex') && files.some((f) => f.assistant === 'codex')) { coverage.push('Codex tool failures: not recorded.'); }
    if (skippedLarge) { coverage.push(`${skippedLarge} Copilot ${skippedLarge === 1 ? 'chat is' : 'chats are'} larger than 64 MB and not counted.`); }
    if (unreadable) { coverage.push(`${unreadable} ${unreadable === 1 ? 'chat' : 'chats'} could not be read.`); }

    return {
        period: opts.period,
        label: r.label,
        from: r.from === null ? null : new Date(r.from).toISOString(),
        to: new Date(r.to).toISOString(),
        assistants,
        tiles,
        deltas,
        perDay,
        byAssistant,
        models: modelRows,
        projects: projectRows,
        topChats,
        topBy,
        tools: toolRows,
        ...(assistants.includes('codex') && codexLimits ? { codexLimits } : {}),
        coverage,
        chats: chats.size,
        ...(opts.project !== undefined ? { project: opts.project } : {}),
        ...extras(files, r, opts),
    };
}

/** The 0.4.0 additions, over the files already filtered by assistant and project. */
function extras(files: readonly FileSummary[], r: Range, opts: AggregateOptions): Pick<UsageData, 'heatmap' | 'calendar' | 'streak' | 'creditsMonth' | 'topFiles' | 'topFilePaths' | 'projectSpark' | 'home'> {
    const read = files.filter((f) => !f.skipped);
    const off = opts.offsetMin;
    const allPrompts = new Map<string, number>();
    const periodPrompts = new Map<string, number>();
    const activeDays = new Set<string>();
    for (const f of read) {
        for (const row of f.hours) {
            if (row.prompts <= 0) { continue; }
            allPrompts.set(row.hour, (allPrompts.get(row.hour) ?? 0) + row.prompts);
            activeDays.add(localDayOfHour(row.hour, off));
            if (inRange(row.hour, r.from, r.to)) { periodPrompts.set(row.hour, (periodPrompts.get(row.hour) ?? 0) + row.prompts); }
        }
    }
    const todayStart = startOfLocalDay(opts.now, off);
    const today = dayKey(todayStart + 12 * HOUR, off);
    const year = Number(today.slice(0, 4));

    // Copilot credits per day of this month.
    const monthPrefix = today.slice(0, 8);
    const credits = new Map<string, number>();
    for (const f of read) {
        for (const row of f.hours) {
            if (row.credits === null || row.credits === 0) { continue; }
            const day = localDayOfHour(row.hour, off);
            if (day.startsWith(monthPrefix) && day <= today) { credits.set(day, (credits.get(day) ?? 0) + row.credits); }
        }
    }
    const creditsMonth = [...credits.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, c]) => ({ date, credits: Math.round(c * 100) / 100 }));

    // Files touched in the period.
    const edits = new Map<string, { edits: number; chats: Set<string> }>();
    for (const f of read) {
        for (const [key, n] of Object.entries(f.edits ?? {})) {
            const { hour, file } = splitEditKey(key);
            if (!inRange(hour, r.from, r.to)) { continue; }
            const e = edits.get(file) ?? { edits: 0, chats: new Set<string>() };
            e.edits += n;
            e.chats.add(f.id);
            edits.set(file, e);
        }
    }
    const top = topFiles(edits, opts.workspaceFolders ?? [], opts.home);

    // Last N local days, oldest first.
    const lastDays = (n: number): string[] => {
        const out: string[] = [];
        for (let i = n - 1; i >= 0; i--) { out.push(dayKey(addLocalDays(todayStart, -i, off) + 12 * HOUR, off)); }
        return out;
    };
    const days30 = lastDays(30);
    const index30 = new Map(days30.map((d, i) => [d, i]));
    const projectSpark: Record<string, number[]> = {};
    for (const f of read) {
        for (const row of f.hours) {
            if (row.prompts <= 0) { continue; }
            const i = index30.get(localDayOfHour(row.hour, off));
            if (i === undefined) { continue; }
            const p = f.project ?? NO_PROJECT;
            (projectSpark[p] ??= new Array<number>(30).fill(0))[i] += row.prompts;
        }
    }

    // Home: today, the whole of yesterday, the last 7 days against the 7 before, 14 days of prompts.
    const yStart = addLocalDays(todayStart, -1, off);
    const week = periodRange(7, opts.now, off);
    const perDay = new Map<string, number>();
    for (const [hour, n] of allPrompts) { const d = localDayOfHour(hour, off); perDay.set(d, (perDay.get(d) ?? 0) + n); }
    const todayBy = Object.fromEntries(ASSISTANTS.map((a) => {
        const t = tilesOf(read.filter((f) => f.assistant === a), todayStart, opts.now, off);
        return [a, { prompts: t.prompts, tokens: t.tokens, credits: t.credits }];
    })) as Record<Assistant, DayFigures>;

    return {
        heatmap: hourWeekdayGrid(periodPrompts, off),
        calendar: yearCalendar(allPrompts, year, off),
        streak: activeDayStreaks(activeDays, today),
        creditsMonth,
        topFiles: top.map(({ file: _file, ...t }) => t),
        topFilePaths: top.map((t) => t.file),
        projectSpark,
        home: {
            today: tilesOf(read, todayStart, opts.now, off),
            yesterday: tilesOf(read, yStart, todayStart, off),
            week: tilesOf(read, week.from, week.to, off),
            lastWeek: tilesOf(read, week.prevFrom, week.prevTo as number, off),
            spark14: lastDays(14).map((d) => perDay.get(d) ?? 0),
            todayBy,
        },
    };
}
