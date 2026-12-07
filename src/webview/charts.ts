/**
 * Chart helpers and the chats figures of the Usage tab (chats by assistant, storage, largest chats),
 * as SVG charts, each with a table twin ("Show as table").
 * Categories use horizontal bars; days use columns. Colour marks the assistant only. No pies, no gauges.
 * Charts are built with createElementNS and textContent; titles from chats are text, never markup.
 */
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import type { StatsData } from '../vscode/chats-protocol';
import { formatBytes } from '../vscode/dashboard';
import { el } from './md-dom';
import { renderProgress } from './progress';

const NS = 'http://www.w3.org/2000/svg';
export const BAR_W = 320;
export const LABEL_W = 170;
export const ROW_H = 24;

export function svg(doc: Document, tag: string, attrs: Record<string, string | number> = {}): SVGElement {
    const e = doc.createElementNS(NS, tag) as SVGElement;
    for (const [k, v] of Object.entries(attrs)) { e.setAttribute(k, String(v)); }
    return e;
}

export function titled(doc: Document, e: SVGElement, text: string): SVGElement {
    const t = svg(doc, 'title');
    t.textContent = text;
    e.appendChild(t);
    return e;
}

export function table(doc: Document, head: string[], rows: (string | number)[][]): HTMLTableElement {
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
export function figure(doc: Document, caption: string, chart: Element, twin: HTMLTableElement, note?: string): HTMLElement {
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

export function legend(doc: Document, keys: readonly Assistant[]): HTMLElement {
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

/** A small bar sparkline of daily values. */
export function sparkline(doc: Document, values: readonly number[], label: string, days?: readonly string[]): SVGElement {
    const W = 140;
    const H = 28;
    const max = Math.max(1, ...values);
    const w = W / Math.max(values.length, 1);
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H}`, class: 'spark', role: 'img', 'aria-label': label });
    values.forEach((v, i) => {
        const h = v > 0 ? Math.max(2, (v / max) * H) : 1;
        s.appendChild(titled(doc, svg(doc, 'rect', { x: (i * w + 1).toFixed(1), y: (H - h).toFixed(1), width: Math.max(1, w - 2).toFixed(1), height: h.toFixed(1), class: v > 0 ? 'spark-on' : 'spark-off' }), `${days?.[i] ?? `day ${i + 1}`}: ${v}`));
    });
    return s;
}

export interface BarItem { label: string; value: number; display: string; cls?: string; id?: string }

/** Horizontal bars, largest first (or in the given order), widths proportional to the largest value. */
export function renderBars(doc: Document, caption: string, items: BarItem[], onClick?: (id: string) => void, note?: string, keepOrder = false): HTMLElement {
    const sorted = keepOrder ? [...items] : [...items].sort((a, b) => b.value - a.value);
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

export interface StatsView {
    readonly el: HTMLElement;
    render(stats: StatsData): void;
}

/** The chats figures (U-11), shown in AI › Overview: chats and storage by assistant, and the largest chats. */
export function createStats(doc: Document, onOpenChat: (id: string) => void): StatsView {
    const root = el(doc, 'div', 'stats');
    root.appendChild(renderProgress(doc, undefined, { label: 'Counting your chats…' }));
    return {
        el: root,
        render(st: StatsData): void {
            root.textContent = '';
            const total = ASSISTANTS.reduce((n, a) => n + st.perAssistant[a], 0);
            if (total === 0) {
                root.appendChild(el(doc, 'p', undefined, 'No chats found.'));
                const where = el(doc, 'button', 'action', 'Where did Axyome Lite look?');
                where.type = 'button';
                where.dataset.tab = 'where';
                root.appendChild(where);
                return;
            }
            // These three count every chat on this computer, not the selected period: the titles say so.
            root.appendChild(renderBars(doc, 'Chats by assistant (all chats, any date)', ASSISTANTS.map((a) => ({ label: ASSISTANT_LABEL[a], value: st.perAssistant[a], display: st.perAssistant[a].toLocaleString('en-US'), cls: `s-${a}` }))));
            root.appendChild(renderBars(doc, 'Disk space by assistant (all chats)',ASSISTANTS.map((a) => ({ label: ASSISTANT_LABEL[a], value: st.storage[a], display: formatBytes(st.storage[a]), cls: `s-${a}` }))));
            root.appendChild(renderBars(doc, 'Largest chats (any date)', st.largest.map((l) => ({ label: l.title ?? l.id.split(':')[1]?.slice(0, 8) ?? l.id, value: l.size, display: formatBytes(l.size), cls: `s-${l.assistant}`, id: l.id })), onOpenChat, 'Click a bar to open that chat.'));
        },
    };
}
