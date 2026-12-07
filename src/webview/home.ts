/**
 * The Home tab (LD-2): today's four hero figures, the active-day streak with 14 days of prompts, this week against
 * last week, the Claude Code retention alert, and the two ways to take the figures out: "Share my month" (a card with
 * counts only, LD-8) and "Export report" (Markdown tables, LD-9). DOM only; figures are text.
 */
import { CARD_HEIGHT, CARD_WIDTH } from '../render/wrapped-svg';
import { cardFigures, periodCardText, renderPeriodCardSvg } from '../render/period-card';
import type { Delta, Tiles } from '../usage/aggregate';
import { windowLabel } from '../usage/codex-limits';
import type { UsageView, WebviewMessage } from '../vscode/chats-protocol';
import { formatTokens } from '../vscode/dashboard';
import { sparkline } from './charts';
import { el } from './md-dom';
import { credits, renderRetention } from './usage';

type Post = (m: WebviewMessage) => void;
const n = (x: number): string => Math.round(x).toLocaleString('en-US');

/** "Share my month" and its siblings: the card's word for the period. */
export function shareWord(period: UsageView['period']): string {
    return period === 'today' ? 'day' : period === 7 ? 'week' : period === 30 ? 'month' : period === 90 ? 'quarter' : 'stats';
}

function pct(cur: number, prev: number): Delta {
    if (prev === 0) { return cur === 0 ? 0 : 'new'; }
    return Math.round(((cur - prev) / prev) * 100);
}
const deltaShort = (d: Delta): string => (d === null ? '' : d === 'new' ? 'new' : d === 0 ? 'same' : `${d > 0 ? '+' : '−'}${Math.abs(d)} %`);

function hero(doc: Document, key: string, label: string, value: string, sub: string): HTMLElement {
    const t = el(doc, 'div', 'hero');
    t.dataset.hero = key;
    t.appendChild(el(doc, 'div', 'hero-label', label));
    t.appendChild(el(doc, 'div', 'hero-value', value));
    t.appendChild(el(doc, 'div', 'hero-sub', sub));
    return t;
}

/** The card's SVG as a data URL (the panel's CSP allows `data:` images only). */
export function svgDataUrl(svgText: string): string {
    const bytes = new TextEncoder().encode(svgText);
    let bin = '';
    for (const b of bytes) { bin += String.fromCharCode(b); }
    return `data:image/svg+xml;base64,${btoa(bin)}`;
}

/** Draws the card on a 2× canvas and returns the PNG data URL; undefined where the page has no canvas. */
export function cardPng(doc: Document, svgText: string): Promise<string | undefined> {
    return new Promise((resolve) => {
        const img = doc.createElement('img');
        img.onload = () => {
            const c = doc.createElement('canvas');
            c.width = CARD_WIDTH * 2;
            c.height = CARD_HEIGHT * 2;
            const g = c.getContext('2d');
            if (!g) { resolve(undefined); return; }
            g.scale(2, 2);
            g.drawImage(img, 0, 0, CARD_WIDTH, CARD_HEIGHT);
            try { resolve(c.toDataURL('image/png')); } catch { resolve(undefined); }
        };
        img.onerror = () => resolve(undefined);
        img.src = svgDataUrl(svgText);
    });
}

export function renderHome(doc: Document, v: UsageView, post: Post, now: number): HTMLElement {
    const root = el(doc, 'div', 'home');
    const h = v.home;
    const heroes = el(doc, 'div', 'heroes');
    heroes.appendChild(hero(doc, 'prompts', 'Prompts today', n(h.today.prompts), `yesterday ${n(h.yesterday.prompts)}`));
    heroes.appendChild(hero(doc, 'tokens', 'Tokens today', formatTokens(h.today.tokens), `yesterday ${formatTokens(h.yesterday.tokens)}`));
    heroes.appendChild(hero(doc, 'credits', 'Copilot credits today', h.today.credits === null ? '—' : credits(h.today.credits), h.today.credits === null ? 'none recorded today' : 'as recorded in your chat files'));
    const live = v.codexLimits?.windows.filter((w) => Date.parse(w.resetsAt) > now).sort((a, b) => b.usedPercent - a.usedPercent)[0];
    heroes.appendChild(hero(doc, 'codex', 'Codex limit', live ? `${Math.round(live.usedPercent)} %` : '—', live ? `${windowLabel(live.minutes)} window` : v.codexLimits ? 'reset since the last Codex turn' : 'no Codex limit recorded'));
    root.appendChild(heroes);

    const row = el(doc, 'div', 'grid2');
    const streak = el(doc, 'section', 'card streak');
    streak.appendChild(el(doc, 'h3', undefined, 'Streak'));
    const s = v.streak;
    streak.appendChild(el(doc, 'p', 'streak-text', s.current > 0 ? `${n(s.current)} ${s.current === 1 ? 'day' : 'days'} in a row, longest ${n(s.longest)}` : `No streak right now; longest ${n(s.longest)} ${s.longest === 1 ? 'day' : 'days'}`));
    streak.appendChild(sparkline(doc, h.spark14, 'Prompts per day, last 14 days'));
    streak.appendChild(el(doc, 'p', 'note', 'Prompts per day, last 14 days'));
    row.appendChild(streak);
    const week = el(doc, 'section', 'card week');
    week.appendChild(el(doc, 'h3', undefined, 'This week vs last week'));
    const line = (label: string, cur: number, prev: number, fmt: (x: number) => string): void => {
        week.appendChild(el(doc, 'p', 'week-line', `${label} ${fmt(cur)} (${deltaShort(pct(cur, prev))}; last week ${fmt(prev)})`));
    };
    const W: Tiles = h.week;
    const L: Tiles = h.lastWeek;
    line('Prompts', W.prompts, L.prompts, n);
    line('Tokens', W.tokens, L.tokens, formatTokens);
    if (W.credits !== null || L.credits !== null) { line('Copilot credits', W.credits ?? 0, L.credits ?? 0, credits); }
    line('Active days', W.activeDays, L.activeDays, n);
    row.appendChild(week);
    root.appendChild(row);

    if (v.retention) { const r = renderRetention(doc, v.retention, post); if (r && v.retention.soon + v.retention.past > 0) { r.classList.add('alert'); root.appendChild(r); } }

    // Share and export.
    const actions = el(doc, 'div', 'home-actions');
    const word = shareWord(v.period);
    const share = el(doc, 'button', 'action primary', `Share my ${word}`);
    share.type = 'button';
    share.title = 'A picture with counts only: no names, titles, paths or models';
    const report = el(doc, 'button', 'action', 'Export report');
    report.type = 'button';
    report.title = `The ${v.label.toLowerCase()} figures as a Markdown file`;
    const withProjects = el(doc, 'input');
    withProjects.type = 'checkbox';
    withProjects.id = 'report-projects';
    const lab = el(doc, 'label', 'check', ' Include project names');
    lab.htmlFor = 'report-projects';
    lab.prepend(withProjects);
    report.addEventListener('click', () => post({ command: 'exportReport', includeProjects: withProjects.checked }));
    actions.appendChild(share);
    actions.appendChild(report);
    actions.appendChild(lab);
    root.appendChild(actions);

    const preview = el(doc, 'div', 'card-preview');
    preview.hidden = true;
    share.addEventListener('click', () => {
        const f = cardFigures(v);
        const svgText = renderPeriodCardSvg(f);
        preview.textContent = '';
        const img = el(doc, 'img', 'card-img');
        img.alt = periodCardText(f);
        img.src = svgDataUrl(svgText);
        preview.appendChild(img);
        preview.appendChild(el(doc, 'p', 'note', 'Made on this computer. Nothing is uploaded; save it and share it only if you want to.'));
        const bar = el(doc, 'p', 'actions');
        const save = el(doc, 'button', 'action', 'Save image…');
        save.type = 'button';
        save.addEventListener('click', () => {
            void cardPng(doc, svgText).then((png) => post({ command: 'saveCard', svg: svgText, png: png ?? 'data:image/png;base64,' }));
        });
        const copy = el(doc, 'button', 'action', 'Copy text');
        copy.type = 'button';
        copy.addEventListener('click', () => post({ command: 'copyCardText' }));
        bar.appendChild(save);
        bar.appendChild(copy);
        preview.appendChild(bar);
        preview.hidden = false;
    });
    root.appendChild(preview);

    const links = el(doc, 'p', 'stats-links');
    const year = el(doc, 'button', 'link-button', 'My AI coding year');
    year.type = 'button';
    year.addEventListener('click', () => post({ command: 'wrapped' }));
    const xm = el(doc, 'button', 'link-button', 'Memory, code changes and git history: Axyome XM');
    xm.type = 'button';
    xm.addEventListener('click', () => post({ command: 'xm' }));
    links.appendChild(year);
    links.appendChild(xm);
    root.appendChild(links);
    return root;
}
