/**
 * The usage cards (0.3.0's Usage tab), placed by the dashboard's tabs since 0.4.0: prompts, requests, tool calls,
 * active days, tokens and Copilot credits for a period, from the chat files on this machine. DOM only and hand-made
 * SVG; every chat title, model, tool and project name is set as text, never markup. Clicks post messages; the
 * extension checks every name and id.
 */
import { ASSISTANT_LABEL, ASSISTANTS } from '../model';
import type { Delta, Period, Tiles } from '../usage/aggregate';
import { windowLabel, type CodexLimits } from '../usage/codex-limits';
import type { UsageView, WebviewMessage } from '../vscode/chats-protocol';
import { formatTokens } from '../vscode/dashboard';
import { BAR_W, figure, LABEL_W, legend, ROW_H, sparkline, svg, table, titled } from './charts';
import { el } from './md-dom';

type Post = (m: WebviewMessage) => void;

export const RETENTION_DOCS_URL = 'https://code.claude.com/docs/en/settings';
const n = (x: number): string => Math.round(x).toLocaleString('en-US');
export const credits = (x: number): string => x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const when = (iso: string | number): string => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function card(doc: Document, title: string, cls = ''): HTMLElement {
    const c = el(doc, 'section', `card ${cls}`.trim());
    c.appendChild(el(doc, 'h3', undefined, title));
    return c;
}

function button(doc: Document, text: string, cls: string, onClick: () => void): HTMLButtonElement {
    const b = el(doc, 'button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
}

/** "+12 % vs previous 7 days", "new vs …", "same as …"; '' when there is no previous period. */
export function deltaText(d: Delta, period: Period): string {
    if (d === null) { return ''; }
    const prev = period === 'today' ? 'yesterday' : `previous ${period} days`;
    if (d === 'new') { return `new vs ${prev}`; }
    if (d === 0) { return `same as ${prev}`; }
    return `${d > 0 ? '+' : '−'}${Math.abs(d)} % vs ${prev}`;
}

/** U-1: six tiles. */
export function renderTiles(doc: Document, v: UsageView): HTMLElement {
    const box = el(doc, 'div', 'tiles');
    const items: [keyof Tiles, string, string][] = [
        ['prompts', 'Prompts', n(v.tiles.prompts)],
        ['requests', 'Requests', n(v.tiles.requests)],
        ['toolCalls', 'Tool calls', n(v.tiles.toolCalls)],
        ['activeDays', 'Active days', n(v.tiles.activeDays)],
        ['tokens', 'Tokens', formatTokens(v.tiles.tokens)],
        ['credits', 'Copilot credits', v.tiles.credits === null ? '—' : credits(v.tiles.credits)],
    ];
    for (const [key, label, value] of items) {
        const t = el(doc, 'div', 'tile');
        t.dataset.tile = key;
        t.appendChild(el(doc, 'div', 'tile-label', label));
        t.appendChild(el(doc, 'div', 'tile-value', value));
        const d = deltaText(v.deltas[key], v.period);
        if (d) { t.appendChild(el(doc, 'div', 'tile-delta', d)); }
        if (key === 'credits') {
            t.appendChild(el(doc, 'div', 'tile-note', v.tiles.credits === null ? 'not recorded in this period' : `≈ $${(v.tiles.credits / 100).toFixed(2)} · 1 credit = $0.01 (GitHub)`));
        }
        box.appendChild(t);
    }
    return box;
}

/** U-2: prompts per local day, stacked by assistant, with the tool calls as a line. */
export function renderActivity(doc: Document, days: UsageView['perDay']): HTMLElement {
    const W = 600;
    const H = 120;
    const count = Math.max(days.length, 1);
    const colW = W / count;
    const max = Math.max(1, ...days.map((d) => d.copilot + d.claude + d.codex));
    const maxTools = Math.max(1, ...days.map((d) => d.toolCalls));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${W} ${H + 16}`, class: 'perday', role: 'img', 'aria-label': `Prompts per day, ${days.length} days` });
    days.forEach((d, i) => {
        const g = svg(doc, 'g', { class: 'day' });
        let y = H;
        for (const a of ASSISTANTS) {
            const v = d[a];
            if (v <= 0) { continue; }
            const h = (v / max) * H;
            y -= h;
            g.appendChild(titled(doc, svg(doc, 'rect', { x: (i * colW + colW * 0.15).toFixed(2), y: y.toFixed(2), width: (colW * 0.7).toFixed(2), height: h.toFixed(2), class: `s-${a}` }), `${d.date}: ${ASSISTANT_LABEL[a]} ${v} prompts`));
        }
        s.appendChild(g);
    });
    if (days.some((d) => d.toolCalls > 0)) {
        const pts = days.map((d, i) => `${(i * colW + colW / 2).toFixed(1)},${(H - (d.toolCalls / maxTools) * H).toFixed(1)}`).join(' ');
        s.appendChild(titled(doc, svg(doc, 'polyline', { points: pts, class: 'tool-line', fill: 'none' }), `Tool calls per day (scaled to its own maximum, ${n(maxTools)})`));
    }
    if (days.length) {
        s.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: H + 13, class: 'axis' }), { textContent: days[0].date }));
        s.appendChild(Object.assign(svg(doc, 'text', { x: W, y: H + 13, class: 'axis', 'text-anchor': 'end' }), { textContent: days[days.length - 1].date }));
    }
    const wrap = el(doc, 'div');
    wrap.appendChild(s);
    wrap.appendChild(legend(doc, ASSISTANTS));
    const twin = table(doc, ['Date', ...ASSISTANTS.map((a) => ASSISTANT_LABEL[a]), 'Tool calls'], days.map((d) => [d.date, d.copilot, d.claude, d.codex, d.toolCalls]));
    return figure(doc, 'Prompts per day', wrap, twin, 'The line shows tool calls per day.');
}

const PARTS = [['input', 'Input'], ['output', 'Output'], ['cacheRead', 'Cache read'], ['cacheWrite', 'Cache write']] as const;

/** U-4: one stacked bar per assistant (input, output, cache read, cache write). */
export function renderTokensByAssistant(doc: Document, by: UsageView['byAssistant']): HTMLElement {
    const rows = ASSISTANTS.filter((a) => by[a] !== null).map((a) => [a, by[a]] as const);
    const max = Math.max(1, ...rows.map((r) => r[1]?.total ?? 0));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${LABEL_W + BAR_W + 90} ${Math.max(rows.length, 1) * ROW_H}`, class: 'bars', role: 'img', 'aria-label': 'Tokens by assistant' });
    rows.forEach(([a, t], k) => {
        if (!t) { return; }
        const g = svg(doc, 'g', { class: 'token-row' });
        const y = k * ROW_H;
        g.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: y + 16, class: 'bar-label' }), { textContent: ASSISTANT_LABEL[a] }));
        let x = LABEL_W;
        for (const [key, label] of PARTS) {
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
    for (const [key, label] of PARTS) {
        const item = el(doc, 'span', 'legend-item');
        item.appendChild(el(doc, 'span', `swatch tk-${key}`));
        item.appendChild(doc.createTextNode(label));
        l.appendChild(item);
    }
    wrap.appendChild(l);
    const twin = table(doc, ['', ...PARTS.map((p) => p[1]), 'Total'], rows.map(([a, t]) => [ASSISTANT_LABEL[a], ...PARTS.map((p) => (t ? formatTokens(t[p[0]]) : '')), t ? formatTokens(t.total) : '']));
    const note = by.copilot ? 'Copilot records no cache split: its tokens show as input and output.' : undefined;
    return figure(doc, 'Tokens by assistant', wrap, twin, note);
}

/** U-3: models, sorted by tokens; bars of total tokens with a full table twin. */
export function renderModels(doc: Document, models: UsageView['models']): HTMLElement {
    const sorted = [...models].sort((a, b) => b.total - a.total);
    const max = Math.max(1, ...sorted.map((m) => m.total));
    const s = svg(doc, 'svg', { viewBox: `0 0 ${LABEL_W + BAR_W + 90} ${Math.max(sorted.length, 1) * ROW_H}`, class: 'bars', role: 'img', 'aria-label': 'Tokens by model' });
    sorted.forEach((m, k) => {
        const y = k * ROW_H;
        const g = svg(doc, 'g', { class: 'bar-row model-row' });
        const label = m.model.length > 26 ? `${m.model.slice(0, 25)}…` : m.model;
        g.appendChild(Object.assign(svg(doc, 'text', { x: 0, y: y + 16, class: 'bar-label' }), { textContent: label }));
        const w = (m.total / max) * BAR_W;
        g.appendChild(titled(doc, svg(doc, 'rect', { x: LABEL_W, y: y + 4, width: w.toFixed(2), height: ROW_H - 8, class: `s-${m.assistant}` }), `${m.model}: ${formatTokens(m.total)}`));
        g.appendChild(Object.assign(svg(doc, 'text', { x: LABEL_W + w + 6, y: y + 16, class: 'bar-value' }), { textContent: formatTokens(m.total) }));
        s.appendChild(g);
    });
    const twin = table(doc, ['Assistant', 'Model', 'Requests', 'Input', 'Output', 'Cache read', 'Cache write', 'Cache hit', 'Credits', 'Total'], sorted.map((m) => [
        ASSISTANT_LABEL[m.assistant], m.model, n(m.requests), formatTokens(m.input), formatTokens(m.output),
        m.assistant === 'copilot' ? '—' : formatTokens(m.cacheRead), m.assistant === 'copilot' ? '—' : formatTokens(m.cacheWrite),
        m.cacheHit === null ? '—' : `${Math.round(m.cacheHit * 100)} %`, m.credits === null ? '—' : credits(m.credits), formatTokens(m.total),
    ]));
    return figure(doc, 'Models', s, twin, 'Cache hit = cache read / (input + cache read). Copilot records no cache split.');
}

/** U-5: projects, with a 30-day sparkline each (LD-5); a click shows the Chats tab filtered to that project. */
export function renderProjects(doc: Document, projects: UsageView['projects'], post: Post, spark?: UsageView['projectSpark']): HTMLElement {
    const c = card(doc, 'Projects');
    const shown = projects.slice(0, spark ? 30 : 15);
    const t = table(doc, ['Project', 'Chats', 'Prompts', 'Tokens', 'Credits', 'Last active'], shown.map((p) => [p.project, n(p.chats), n(p.prompts), formatTokens(p.tokens), p.credits === null ? '—' : credits(p.credits), p.lastActive.slice(0, 10)]));
    t.classList.add('usage-table');
    if (spark) {
        t.querySelector('thead tr')?.appendChild(el(doc, 'th', undefined, 'Last 30 days'));
        [...t.querySelectorAll('tbody tr')].forEach((tr, i) => {
            const td = el(doc, 'td', 'spark-cell');
            td.appendChild(sparkline(doc, spark[shown[i].project] ?? new Array<number>(30).fill(0), `${shown[i].project}: prompts per day, last 30 days`));
            tr.appendChild(td);
        });
    }
    [...t.querySelectorAll('tbody tr')].forEach((tr, i) => {
        const project = shown[i].project;
        const row = tr as HTMLElement;
        row.classList.add('clickable');
        row.tabIndex = 0;
        row.title = `Show the chats of ${project}`;
        const go = (): void => post({ command: 'filterProject', project });
        row.addEventListener('click', go);
        row.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') { go(); } });
    });
    c.appendChild(projects.length ? t : el(doc, 'p', 'note', 'No project in this period.'));
    return c;
}

/** U-6: the 10 chats with most tokens (or credits when only Copilot is on); a click opens the chat. */
export function renderTopChats(doc: Document, v: UsageView, post: Post): HTMLElement {
    const c = card(doc, v.topBy === 'credits' ? 'Top chats by Copilot credits' : 'Top chats by tokens');
    const list = el(doc, 'ol', 'top-chats');
    for (const ch of v.topChats) {
        const li = el(doc, 'li', 'clickable');
        li.tabIndex = 0;
        li.appendChild(el(doc, 'span', `swatch s-${ch.assistant}`));
        li.appendChild(el(doc, 'span', 'top-title', ch.title ?? ch.id.split(':')[1]?.slice(0, 8) ?? ch.id));
        li.appendChild(el(doc, 'span', 'top-value', v.topBy === 'credits' ? `${credits(ch.credits ?? 0)} credits` : formatTokens(ch.tokens)));
        const go = (): void => post({ command: 'openChat', id: ch.id });
        li.addEventListener('click', go);
        li.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') { go(); } });
        list.appendChild(li);
    }
    c.appendChild(v.topChats.length ? list : el(doc, 'p', 'note', 'No chat in this period.'));
    return c;
}

/** U-7: top tools per assistant, with the failure rate where it is recorded. */
export function renderTools(doc: Document, tools: UsageView['tools']): HTMLElement {
    const c = card(doc, 'Tools');
    const t = table(doc, ['Assistant', 'Tool', 'Calls', 'Failed'], tools.map((x) => [ASSISTANT_LABEL[x.assistant], x.name, n(x.calls), x.failurePct === null ? 'not recorded' : `${x.failurePct} %`]));
    t.classList.add('usage-table');
    c.appendChild(tools.length ? t : el(doc, 'p', 'note', 'No tool call in this period.'));
    return c;
}

/** U-8: the Codex limit windows, as of the newest Codex turn that recorded them. */
export function renderCodexLimits(doc: Document, limits: CodexLimits, now: number): HTMLElement {
    const c = card(doc, 'Codex limits', 'codex-limits');
    for (const w of limits.windows) {
        const row = el(doc, 'div', 'limit');
        const reset = Date.parse(w.resetsAt) <= now;
        row.appendChild(el(doc, 'div', undefined, reset ? `${windowLabel(w.minutes)} window: reset since ${when(w.resetsAt)}` : `Used ${Math.round(w.usedPercent)} % of the ${windowLabel(w.minutes)} window · resets ${when(w.resetsAt)}`));
        const bar = el(doc, 'div', 'meter');
        const fill = el(doc, 'div', 'meter-fill');
        fill.style.width = `${reset ? 0 : Math.min(100, Math.max(0, w.usedPercent))}%`;
        bar.appendChild(fill);
        row.appendChild(bar);
        c.appendChild(row);
    }
    c.appendChild(el(doc, 'p', 'note', `As of the last Codex turn, ${when(limits.at)}${limits.plan ? ` · plan: ${limits.plan}` : ''}.`));
    return c;
}

/** U-9: Claude Code retention; undefined (hidden) when nothing is due and the setting is 90 days or more. */
export function renderRetention(doc: Document, r: NonNullable<UsageView['retention']>, post: Post): HTMLElement | undefined {
    const due = r.soon + r.past;
    if (due === 0 && r.days >= 90) { return undefined; }
    const c = card(doc, 'Claude Code deletes old chats', 'retention');
    const setting = r.fromSetting ? `your setting: ${r.days}` : r.problem ? `your setting ${r.problem}, so the default applies` : 'not set, so the default applies';
    c.appendChild(el(doc, 'p', undefined, `Claude Code deletes chats not used for ${r.days} days (cleanupPeriodDays, default 30; ${setting}). Axyome Lite counts from each chat's last change.`));
    const parts = [`${r.soon} ${r.soon === 1 ? 'chat reaches' : 'chats reach'} that age in the next 7 days`];
    if (r.past) { parts.push(`${r.past} ${r.past === 1 ? 'is' : 'are'} already past it`); }
    c.appendChild(el(doc, 'p', 'retention-count', `${parts.join('; ')}.`));
    const actions = el(doc, 'p', 'actions');
    if (due > 0) { actions.appendChild(button(doc, `Export these ${due} to Markdown…`, 'action', () => post({ command: 'exportAtRisk' }))); }
    actions.appendChild(button(doc, 'How to keep chats longer', 'link-button', () => post({ command: 'openLink', url: RETENTION_DOCS_URL })));
    c.appendChild(actions);
    return c;
}

/** All cards for one UsageView (the period bar, the chats figures and the links are added by createUsage). */
export function renderUsage(doc: Document, v: UsageView, post: Post, now: number): HTMLElement {
    const body = el(doc, 'div', 'usage-body');
    body.appendChild(renderTiles(doc, v));
    if (v.coverage.length) {
        const cov = el(doc, 'ul', 'coverage');
        for (const line of v.coverage) { cov.appendChild(el(doc, 'li', undefined, line)); }
        body.appendChild(cov);
    }
    body.appendChild(renderActivity(doc, v.perDay));
    const two = (a: HTMLElement, b?: HTMLElement): void => { const g = el(doc, 'div', 'grid2'); g.appendChild(a); if (b) { g.appendChild(b); } body.appendChild(g); };
    two(renderTokensByAssistant(doc, v.byAssistant), renderModels(doc, v.models));
    two(renderProjects(doc, v.projects, post), renderTopChats(doc, v, post));
    two(renderTools(doc, v.tools), v.codexLimits ? renderCodexLimits(doc, v.codexLimits, now) : undefined);
    if (v.retention) { const r = renderRetention(doc, v.retention, post); if (r) { body.appendChild(r); } }
    return body;
}
