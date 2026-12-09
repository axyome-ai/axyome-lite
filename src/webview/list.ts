/**
 * The chat list: a filter on titles and project names (never on chat text), assistant chips, a date range, day groups
 * and keyboard navigation. Rows are rendered in pages of LIST_PAGE.
 */
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import type { SessionRow } from '../vscode/chats-protocol';
import { el } from './md-dom';
import { renderProgress, updateProgress } from './progress';

export const LIST_PAGE = 200;
export type Bucket = 'TODAY' | 'YESTERDAY' | 'LAST 7 DAYS' | 'LAST 30 DAYS' | 'OLDER';
export const RANGES = [0, 7, 30, 90] as const;

export interface Filter { text: string; assistant: Assistant | 'all'; range: number }
export const NO_FILTER: Filter = { text: '', assistant: 'all', range: 0 };

const DAY = 24 * 3600 * 1000;
const startOfDay = (ms: number): number => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/** The day group of a chat last changed at `mtimeMs`, in local days. */
export function dayBucket(mtimeMs: number, nowMs: number): Bucket {
    const days = Math.round((startOfDay(nowMs) - startOfDay(mtimeMs)) / DAY);
    if (days <= 0) { return 'TODAY'; }
    if (days === 1) { return 'YESTERDAY'; }
    if (days <= 6) { return 'LAST 7 DAYS'; }
    if (days <= 29) { return 'LAST 30 DAYS'; }
    return 'OLDER';
}

export const shortId = (id: string): string => id.split(':')[1]?.slice(0, 8) ?? id;

/** Rows that match the filter, newest first. Matches the title, the project name and the short id. */
export function applyFilter(rows: readonly SessionRow[], f: Filter, nowMs: number): SessionRow[] {
    const words = f.text.toLowerCase().split(/\s+/).filter(Boolean);
    const since = f.range > 0 ? startOfDay(nowMs) - (f.range - 1) * DAY : -Infinity;
    return rows
        .filter((r) => (f.assistant === 'all' || r.assistant === f.assistant) && r.mtimeMs >= since)
        .filter((r) => {
            if (!words.length) { return true; }
            const hay = `${r.title ?? ''} ${r.project ?? ''} ${shortId(r.id)}`.toLowerCase();
            return words.every((w) => hay.includes(w));
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function timeLabel(ms: number, bucket: Bucket): string {
    const d = new Date(ms);
    const p = (n: number): string => String(n).padStart(2, '0');
    return bucket === 'TODAY' || bucket === 'YESTERDAY' ? `${p(d.getHours())}:${p(d.getMinutes())}` : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface ListOptions {
    now?: () => number;
    onOpen(id: string): void;
    onFilter?(f: Filter): void;
}

export interface ChatList {
    readonly el: HTMLElement;
    setSessions(rows: SessionRow[]): void;
    /** `done`/`total`: how far the titles are read (PB-5); the list's bar shows until they are equal. */
    onTitles(titles: Record<string, string>, projects?: Record<string, string>, done?: number, total?: number): void;
    setFilter(f: Filter): void;
    getFilter(): Filter;
    select(id: string | undefined): void;
    visibleIds(): string[];
}

export function createList(doc: Document, rows0: SessionRow[], filter0: Filter, opts: ListOptions): ChatList {
    const now = opts.now ?? Date.now;
    let rows = rows0.slice();
    let filter: Filter = { ...filter0 };
    let limit = LIST_PAGE;
    let selected: string | undefined;
    let active = -1;
    let visible: SessionRow[] = [];

    const root = el(doc, 'div', 'list');
    const bar = el(doc, 'div', 'list-bar');
    const input = el(doc, 'input', 'list-filter');
    input.type = 'search';
    input.placeholder = 'Filter by title or project…';
    input.setAttribute('aria-label', 'Filter chats by title or project');
    input.value = filter.text;
    bar.appendChild(input);
    const chips = el(doc, 'div', 'chips');
    const chipFor = new Map<string, HTMLButtonElement>();
    for (const a of ['all', ...ASSISTANTS] as const) {
        const b = el(doc, 'button', 'chip', a === 'all' ? 'All' : ASSISTANT_LABEL[a]);
        b.type = 'button';
        b.dataset.assistant = a;
        b.addEventListener('click', () => { filter = { ...filter, assistant: a }; limit = LIST_PAGE; render(); opts.onFilter?.(filter); });
        chipFor.set(a, b);
        chips.appendChild(b);
    }
    bar.appendChild(chips);
    const range = el(doc, 'select', 'range');
    range.setAttribute('aria-label', 'Date range');
    for (const r of RANGES) {
        const o = el(doc, 'option', undefined, r === 0 ? 'Any time' : `Last ${r} days`);
        o.value = String(r);
        range.appendChild(o);
    }
    range.value = String(filter.range);
    range.addEventListener('change', () => { filter = { ...filter, range: Number(range.value) }; limit = LIST_PAGE; render(); opts.onFilter?.(filter); });
    bar.appendChild(range);
    root.appendChild(bar);
    // PB-5: titles still being read (hidden when there is nothing to read).
    const titlesBar = renderProgress(doc, undefined);
    titlesBar.classList.add('list-progress');
    titlesBar.hidden = true;
    root.appendChild(titlesBar);

    const box = el(doc, 'div', 'rows');
    box.setAttribute('role', 'listbox');
    box.setAttribute('aria-label', 'Chats');
    box.tabIndex = 0;
    root.appendChild(box);
    const count = el(doc, 'div', 'count');
    root.appendChild(count);

    let timer: ReturnType<typeof setTimeout> | undefined;
    input.addEventListener('input', () => {
        if (timer) { clearTimeout(timer); }
        timer = setTimeout(() => { filter = { ...filter, text: input.value }; limit = LIST_PAGE; render(); opts.onFilter?.(filter); }, 150);
    });

    const rowEls = (): HTMLElement[] => Array.from(box.querySelectorAll<HTMLElement>('.row'));
    const setActive = (i: number): void => {
        const els = rowEls();
        if (!els.length) { return; }
        active = Math.max(0, Math.min(i, els.length - 1));
        els.forEach((e, k) => e.classList.toggle('active', k === active));
        els[active].scrollIntoView?.({ block: 'nearest' });
        box.setAttribute('aria-activedescendant', els[active].id);
    };
    box.addEventListener('keydown', (ev) => {
        const k = (ev as KeyboardEvent).key;
        if (k === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); } else if (k === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); } else if (k === 'Enter') {
            const e = rowEls()[active];
            if (e?.dataset.id) { ev.preventDefault(); opts.onOpen(e.dataset.id); }
        }
    });

    function render(): void {
        for (const [a, b] of chipFor) { b.classList.toggle('on', filter.assistant === a); b.setAttribute('aria-pressed', String(filter.assistant === a)); }
        visible = applyFilter(rows, filter, now());
        box.textContent = '';
        active = -1;
        let last: Bucket | undefined;
        const nowMs = now();
        visible.slice(0, limit).forEach((r, k) => {
            const bucket = dayBucket(r.mtimeMs, nowMs);
            if (bucket !== last) { box.appendChild(el(doc, 'div', 'group', bucket)); last = bucket; }
            const row = el(doc, 'div', 'row');
            row.id = `row-${k}`;
            row.dataset.id = r.id;
            row.setAttribute('role', 'option');
            row.setAttribute('aria-selected', String(r.id === selected));
            if (r.id === selected) { row.classList.add('selected'); }
            row.appendChild(el(doc, 'div', 'row-title', r.title ?? shortId(r.id)));
            row.appendChild(el(doc, 'div', 'row-meta', [ASSISTANT_LABEL[r.assistant], r.project, timeLabel(r.mtimeMs, bucket)].filter(Boolean).join(' · ')));
            row.addEventListener('click', () => opts.onOpen(r.id));
            box.appendChild(row);
        });
        if (!visible.length) { box.appendChild(el(doc, 'div', 'empty', rows.length ? 'No chat matches this filter.' : 'No chats found.')); }
        if (visible.length > limit) {
            const more = el(doc, 'button', 'more', `Show ${Math.min(LIST_PAGE, visible.length - limit)} more`);
            more.type = 'button';
            more.addEventListener('click', () => { limit += LIST_PAGE; render(); });
            box.appendChild(more);
        }
        const titled = rows.filter((r) => r.title).length;
        const n = (x: number): string => x.toLocaleString('en-US');
        count.textContent = `${n(visible.length)} of ${n(rows.length)} chats${titled < rows.length ? ` · titles ${n(titled)}/${n(rows.length)}` : ''}`;
    }

    render();
    return {
        el: root,
        setSessions(r: SessionRow[]): void {
            // A fresh listing keeps the titles and folder names already filled in for the same chats.
            const known = new Map(rows.map((x) => [x.id, x]));
            rows = r.map((x) => {
                const old = known.get(x.id);
                return old && (!x.title || !x.project) ? { ...x, title: x.title ?? old.title, project: x.project ?? old.project } : x;
            });
            render();
        },
        onTitles(titles: Record<string, string>, projects: Record<string, string> = {}, done?: number, total?: number): void {
            if (done !== undefined && total !== undefined) {
                titlesBar.hidden = !(total > 0 && done < total);
                if (!titlesBar.hidden) { updateProgress(titlesBar, { done, total, noun: 'titles' }); }
            }
            rows = rows.map((r) => {
                const title = !r.title && titles[r.id] ? titles[r.id] : r.title;
                const project = projects[r.id] ?? r.project;
                return title === r.title && project === r.project ? r : { ...r, title, project };
            });
            render();
        },
        setFilter(f: Filter): void { filter = { ...f }; input.value = f.text; range.value = String(f.range); limit = LIST_PAGE; render(); },
        getFilter: () => ({ ...filter }),
        select(id: string | undefined): void { selected = id; render(); },
        visibleIds: () => visible.slice(0, limit).map((r) => r.id),
    };
}
