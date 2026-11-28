/**
 * The Stats tab: the "My chats" figures as SVG charts, each with a table twin ("Show as table").
 * Categories use horizontal bars; days use columns. Colour marks the assistant only. No pies, no gauges.
 * Charts are built with createElementNS and textContent; titles from chats are text, never markup.
 */
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import type { StatsData, WebviewMessage } from '../vscode/chats-protocol';
import { formatBytes, formatTokens } from '../vscode/dashboard';
import { el } from './md-dom';

const NS = 'http://www.w3.org/2000/svg';
export const BAR_W = 320;
const LABEL_W = 170;
const ROW_H = 24;

function svg(doc: Document, tag: string, attrs: Record<string, string | number> = {}): SVGElement {
    const e = doc.createElementNS(NS, tag) as SVGElement;
    for (const [k, v] of Object.entries(attrs)) { e.setAttribute(k, String(v)); }
    return e;
}

function titled(doc: Document, e: SVGElement, text: string): SVGElement {
    const t = svg(doc, 'title');
    t.textContent = text;
    e.appendChild(t);
    return e;
}

function table(doc: Document, head: string[], rows: (string | number)[][]): HTMLTableElement {
    const t = el(doc, 'table', 'chart-table');
    const tr = el(doc, 'tr');
    for (const h of head) { tr.appendChild(el(doc, 'th', undefined, h)); }
    const thead = el(doc, 'thead');
    thead.appendChild(tr);
    t.appendChild(thead);
    const tbody = el(doc, 'tbody');
    for (const r of rows) {
        const row = el(doc, 'tr');
        for (const c of r) { row.appendChild(el(doc, 'td', undefined, String(c))); }
        tbody.appendChild(row);
    }
    t.appendChild(tbody);
    return t;
}

/** A chart with its caption and a "Show as table" toggle. */
function figure(doc: Document, caption: string, chart: Element, twin: HTMLTableElement, note?: string): HTMLElement {
    const f = el(doc, 'figure', 'chart');
    f.appendChild(el(doc, 'figcaption', undefined, caption));
    f.appendChild(chart);
    if (note) { f.appendChild(el(doc, 'p', 'note', note)); }
    const toggle = el(doc, 'button', 'link-button', 'Show as table');
    toggle.type = 'button';
    twin.hidden = true;
    toggle.addEventListener('click', () => { twin.hidden = !twin.hidden; toggle.textContent = twin.hidden ? 'Show as table' : 'Hide table'; });
    f.appendChild(toggle);
    f.appendChild(twin);
    return f;
}

function legend(doc: Document, keys: readonly Assistant[]): HTMLElement {
    const l = el(doc, 'div', 'legend');
    for (const a of keys) {
        const item = el(doc, 'span', 'legend-item');
        item.appendChild(el(doc, 'span', `swatch s-${a}`));
        item.appendChild(doc.createTextNode(ASSISTANT_LABEL[a]));
        l.appendChild(item);
    }
    return l;
}

/** CH-1: chats changed per day, one column per day, stacked by assistant. */
export function renderPerDay(doc: Document, days: StatsData['perDayByAssistant']): HTMLElement {
    const W = 600;
    const H = 120;
    const n = Math.max(days.length, 1);
    const colW = W / n;
    const max = Math.max(1, ...days.map((d) => d.copilot + d.claude + d.codex));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H + 16}`, class: 'perday', role: 'img', 'aria-label': `Chats changed per day, last ${days.length} days` });
    days.forEach((d, i) => {
        const g = svg(doc, 'g', { class: 'day' });
        let y = H;
        for (const a of ASSISTANTS) {
            const v = d[a];
            if (v <= 0) { continue; }
            const h = (v / max) * H;
            y -= h;
            g.appendChild(titled(doc, svg(doc, 'rect', { x: (i * colW + colW * 0.15).toFixed(2), y: y.toFixed(2), width: (colW * 0.7).toFixed(2), height: h.toFixed(2), class: `s-${a}` }), `${d.date}: ${ASSISTANT_LABEL[a]} ${v}`));
        }
        s.appendChild(g);
    });
    if (days.length) {
        s.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: H + 13, class: 'axis' }), { textContent: days[0].date }));
        s.appendChild(Object.assign(svg(doc, 'text', { x: W, y: H + 13, class: 'axis', 'text-anchor': 'end' }), { textContent: days[days.length - 1].date }));
    }
    const wrap = el(doc, 'div');
    wrap.appendChild(s);
    wrap.appendChild(legend(doc, ASSISTANTS));
    const twin = table(doc, ['Date', ...ASSISTANTS.map((a) => ASSISTANT_LABEL[a]), 'Total'], days.map((d) => [d.date, d.copilot, d.claude, d.codex, d.copilot + d.claude + d.codex]));
    return figure(doc, `Chats changed per day (last ${days.length} days)`, wrap, twin, 'Counted on the day each chat file last changed.');
}

export interface BarItem { label: string; value: number; display: string; cls?: string; id?: string }

/** Horizontal bars, largest first, widths proportional to the largest value. */
export function renderBars(doc: Document, caption: string, items: BarItem[], onClick?: (id: string) => void, note?: string): HTMLElement {
    const sorted = [...items].sort((a, b) => b.value - a.value);
    const max = Math.max(0, ...sorted.map((i) => i.value));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${LABEL_W + BAR_W + 90} ${Math.max(sorted.length, 1) * ROW_H}`, class: 'bars', role: 'img', 'aria-label': caption });
    sorted.forEach((it, k) => {
        const g = svg(doc, 'g', { class: 'bar-row' });
        const y = k * ROW_H;
        const label = it.label.length > 26 ? `${it.label.slice(0, 25)}…` : it.label;
        g.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: y + 16, class: 'bar-label' }), { textContent: label }));
        const w = max > 0 ? (it.value / max) * BAR_W : 0;
        g.appendChild(titled(doc, svg(doc, 'rect', { x: LABEL_W, y: y + 4, width: w.toFixed(2), height: ROW_H - 8, class: it.cls ?? 'neutral' }), `${it.label}: ${it.display}`));
        g.appendChild(Object.assign(svg(doc, 'text', { x: LABEL_W + w + 6, y: y + 16, class: 'bar-value' }), { textContent: it.display }));
        if (onClick && it.id) {
            const id = it.id;
            g.setAttribute('class', 'bar-row clickable');
            g.setAttribute('tabindex', '0');
            g.setAttribute('role', 'button');
            g.addEventListener('click', () => onClick(id));
            g.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') { onClick(id); } });
        }
        s.appendChild(g);
    });
    const twin = table(doc, ['', 'Value'], sorted.map((i) => [i.label, i.display]));
    return figure(doc, caption, s, twin, note);
}

/** CH-4: tokens of the last 7 days, one stacked bar per assistant that records them. */
export function renderTokens(doc: Document, tokens: StatsData['tokens']): HTMLElement {
    if (tokens === 'counting') {
        const f = el(doc, 'figure', 'chart');
        f.appendChild(el(doc, 'figcaption', undefined, 'Tokens, last 7 days'));
        f.appendChild(el(doc, 'p', 'note', 'counting…'));
        return f;
    }
    const parts = [['input', 'Input'], ['output', 'Output'], ['cacheRead', 'Cache read'], ['cacheWrite', 'Cache write']] as const;
    const rows = ([['claude', tokens.claude], ['codex', tokens.codex]] as const).filter((r) => r[1] !== null);
    const max = Math.max(1, ...rows.map((r) => (r[1] ? r[1].total : 0)));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${LABEL_W + BAR_W + 90} ${Math.max(rows.length, 1) * ROW_H}`, class: 'bars', role: 'img', 'aria-label': 'Tokens, last 7 days' });
    rows.forEach(([a, t], k) => {
        if (!t) { return; }
        const g = svg(doc, 'g', { class: 'token-row' });
        const y = k * ROW_H;
        g.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: y + 16, class: 'bar-label' }), { textContent: ASSISTANT_LABEL[a] }));
        let x = LABEL_W;
        for (const [key, label] of parts) {
            const w = (t[key] / max) * BAR_W;
            if (t[key] > 0) { g.appendChild(titled(doc, svg(doc, 'rect', { x: x.toFixed(2), y: y + 4, width: w.toFixed(2), height: ROW_H - 8, class: `tk-${key}` }), `${ASSISTANT_LABEL[a]} ${label}: ${formatTokens(t[key])}`)); }
            x += w;
        }
        g.appendChild(Object.assign(svg(doc, 'text', { x: x + 6, y: y + 16, class: 'bar-value' }), { textContent: formatTokens(t.total) }));
        s.appendChild(g);
    });
    const wrap = el(doc, 'div');
    wrap.appendChild(s);
    const l = el(doc, 'div', 'legend');
    for (const [key, label] of parts) {
        const item = el(doc, 'span', 'legend-item');
        item.appendChild(el(doc, 'span', `swatch tk-${key}`));
        item.appendChild(doc.createTextNode(label));
        l.appendChild(item);
    }
    wrap.appendChild(l);
    const twin = table(doc, ['', ...parts.map((p) => p[1]), 'Total'], rows.map(([a, t]) => [ASSISTANT_LABEL[a], ...parts.map((p) => (t ? formatTokens(t[p[0]]) : '')), t ? formatTokens(t.total) : '']));
    return figure(doc, 'Tokens, last 7 days', wrap, twin, 'Copilot: not recorded. Figures are the tokens Claude Code and Codex report in their own files.');
}

export interface StatsView {
    readonly el: HTMLElement;
    readonly days: number;
    render(stats: StatsData): void;
    request(days: number): void;
}

export function createStats(doc: Document, post: (m: WebviewMessage) => void, onOpenChat: (id: string) => void, days0: number): StatsView {
    const root = el(doc, 'div', 'stats');
    let days = [7, 30, 90].includes(days0) ? days0 : 30;
    const bar = el(doc, 'div', 'stats-bar');
    const buttons = new Map<number, HTMLButtonElement>();
    for (const d of [7, 30, 90]) {
        const b = el(doc, 'button', 'chip', `${d} days`);
        b.type = 'button';
        b.dataset.days = String(d);
        b.addEventListener('click', () => view.request(d));
        buttons.set(d, b);
        bar.appendChild(b);
    }
    const body = el(doc, 'div', 'stats-body');
    body.appendChild(el(doc, 'p', 'note', 'Loading…'));
    root.appendChild(bar);
    root.appendChild(body);
    const mark = (): void => { for (const [d, b] of buttons) { b.classList.toggle('on', d === days); b.setAttribute('aria-pressed', String(d === days)); } };
    mark();

    const view: StatsView = {
        el: root,
        get days() { return days; },
        request(d: number): void { days = d; mark(); post({ command: 'stats', days: d }); },
        render(st: StatsData): void {
            days = st.days;
            mark();
            body.textContent = '';
            const total = ASSISTANTS.reduce((n, a) => n + st.perAssistant[a], 0);
            if (total === 0) {
                body.appendChild(el(doc, 'p', undefined, 'No chats found.'));
                const where = el(doc, 'button', 'action', 'Where did Axyome Lite look?');
                where.type = 'button';
                where.dataset.tab = 'where';
                body.appendChild(where);
                return;
            }
            body.appendChild(renderPerDay(doc, st.perDayByAssistant));
            body.appendChild(renderBars(doc, 'Chats by assistant', ASSISTANTS.map((a) => ({ label: ASSISTANT_LABEL[a], value: st.perAssistant[a], display: st.perAssistant[a].toLocaleString('en-US'), cls: `s-${a}` }))));
            body.appendChild(renderBars(doc, 'Storage by assistant', ASSISTANTS.map((a) => ({ label: ASSISTANT_LABEL[a], value: st.storage[a], display: formatBytes(st.storage[a]), cls: `s-${a}` }))));
            body.appendChild(renderTokens(doc, st.tokens));
            body.appendChild(renderBars(doc, 'Largest chats', st.largest.map((l) => ({ label: l.title ?? l.id.split(':')[1]?.slice(0, 8) ?? l.id, value: l.size, display: formatBytes(l.size), cls: `s-${l.assistant}`, id: l.id })), onOpenChat, 'Click a bar to open that chat.'));
            const links = el(doc, 'p', 'stats-links');
            const wrapped = el(doc, 'button', 'action', 'My AI coding year');
            wrapped.type = 'button';
            wrapped.addEventListener('click', () => post({ command: 'wrapped' }));
            const xm = el(doc, 'button', 'action', 'Per model, per hour, history and cost: Axyome XM');
            xm.type = 'button';
            xm.addEventListener('click', () => post({ command: 'xm' }));
            links.appendChild(wrapped);
            links.appendChild(xm);
            body.appendChild(links);
        },
    };
    return view;
}
