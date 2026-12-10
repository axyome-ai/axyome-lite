// @vitest-environment jsdom
/** DW-1…DW-8 and PN-L4: the 0.4.0 dashboard (LD-1…LD-6), rendered in jsdom with a recording VS Code API. */
import * as fs from 'fs';
import * as path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { yearCalendar } from '../../src/usage/patterns';
import type { Boot, UsageView, WebviewMessage } from '../../src/vscode/chats-protocol';
import { formatTokens } from '../../src/vscode/dashboard';
import { renderCalendar, renderHeatmap } from '../../src/webview/activity';
import { renderFilesTouched } from '../../src/webview/files';
import { COPIED, COPY_FALLBACK, copyCardImage, renderHome } from '../../src/webview/home';
import { renderCreditsMonth, renderLimits } from '../../src/webview/limits';
import { BUSY_DELAY_MS, start, type VsApi } from '../../src/webview/main';
import { ALL, FOOTER_LINKS, migrateSavedTab, renderShell, type Filters } from '../../src/webview/shell';
import { XM_LINES } from '../../src/webview/xm';
import { credits } from '../../src/webview/usage';

const NOW = new Date(2026, 10, 28, 10, 0, 0).getTime();

function fakeApi(state?: unknown): VsApi & { posted: WebviewMessage[]; state: unknown } {
    const api = {
        posted: [] as WebviewMessage[],
        state,
        postMessage(m: WebviewMessage) { api.posted.push(m); },
        getState() { return api.state; },
        setState(s: unknown) { api.state = JSON.parse(JSON.stringify(s)); },
    };
    return api;
}
const boot = (over: Partial<Boot> = {}): Boot => ({ tab: 'home', sessions: [], days: 30, redact: true, ...over });
function mount(b: Boot = boot(), api = fakeApi()) {
    document.body.textContent = '';
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    return { app: start(document, window, api, b, () => NOW), api, root: app };
}
const tiles = (prompts: number, tokens: number, cr: number | null) => ({ prompts, requests: prompts * 2, toolCalls: prompts * 3, activeDays: 1, tokens, credits: cr });

/** A hand-written view: every figure below is known. */
const view = (over: Partial<UsageView> = {}): UsageView => ({
    period: 7, label: 'Last 7 days', from: '2026-11-22T00:00:00.000Z', to: '2026-11-28T10:00:00.000Z', assistants: ['copilot', 'claude', 'codex'],
    tiles: { prompts: 120, requests: 340, toolCalls: 410, activeDays: 5, tokens: 1_250_000, credits: 37.5 },
    deltas: { prompts: 12, requests: -8, toolCalls: 0, activeDays: 'new', tokens: null, credits: 25 },
    perDay: Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${22 + i}`, copilot: i, claude: 2 * i, codex: 1, toolCalls: 10 * i })),
    byAssistant: {
        claude: { input: 1000, output: 2000, cacheRead: 900_000, cacheWrite: 47_000, total: 950_000, requests: 200 },
        codex: { input: 50_000, output: 10_000, cacheRead: 140_000, cacheWrite: 0, total: 200_000, requests: 90 },
        copilot: { input: 90_000, output: 10_000, cacheRead: 0, cacheWrite: 0, total: 100_000, requests: 50 },
    },
    models: [], projects: [{ project: 'api', chats: 4, prompts: 80, tokens: 900_000, credits: null, lastActive: '2026-11-28T09:00:00.000Z' }],
    topChats: [], topBy: 'tokens', tools: [], coverage: [], chats: 6,
    heatmap: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h === 9 ? d + 1 : 0))),
    calendar: { year: 2026, days: [], activeDays: 0, prompts: 0 },
    streak: { current: 2, longest: 5 },
    creditsMonth: [{ date: '2026-11-20', credits: 1.5 }],
    topFiles: [{ path: 'src/upload.ts', edits: 7, chats: 2, inWorkspace: true }],
    projectSpark: { api: Array.from({ length: 30 }, (_, i) => (i % 5 === 0 ? 3 : 0)) },
    home: {
        today: tiles(9, 120_000, 1.5), yesterday: tiles(3, 40_000, null),
        week: { ...tiles(120, 1_250_000, 37.5), activeDays: 5 }, lastWeek: { ...tiles(100, 1_000_000, 30), activeDays: 4 },
        spark14: Array.from({ length: 14 }, (_, i) => i),
        todayBy: { copilot: { prompts: 2, tokens: 20_000, credits: 1.5 }, claude: { prompts: 5, tokens: 90_000, credits: null }, codex: { prompts: 2, tokens: 10_000, credits: null } },
    },
    projectNames: ['api', 'web'],
    updatedAt: new Date(2026, 10, 28, 9, 41).getTime(),
    cacheBytes: 1_200_000,
    ...over,
});

const key = (target: Element, k: string): void => { target.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true })); };
const change = (s: HTMLSelectElement, v: string): void => { s.value = v; s.dispatchEvent(new window.Event('change', { bubbles: true })); };

beforeEach(() => { document.body.textContent = ''; });

describe('renderShell', () => {
    it('DW-1 7 tabs and 5 AI sub-tabs; arrow, Home and End keys move the focus; aria-selected on one tab', () => {
        const picked: string[] = [];
        const filters: Filters = { period: 30, assistant: 'all', project: ALL };
        const s = renderShell(document, { filters, onTab: (t) => picked.push(t), onSub: (x) => picked.push(`sub:${x}`), onFilters: () => undefined, onRefresh: () => undefined });
        document.body.appendChild(s.el);
        const tabs = [...s.el.querySelectorAll<HTMLButtonElement>('.tabs [role="tab"]')];
        expect(tabs.map((b) => b.textContent)).toEqual(['Home', 'Chats', 'Activity', 'AI', 'Projects', 'Limits', 'Where']);
        expect([...s.el.querySelectorAll('.subtabs [role="tab"]')].map((b) => b.textContent)).toEqual(['Overview', 'Models', 'Tools', 'Top chats', 'Files']);
        const selected = () => tabs.filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.tab);
        expect(selected()).toEqual(['home']);
        key(tabs[0], 'ArrowRight');
        expect(selected()).toEqual(['chats']);
        expect(document.activeElement).toBe(tabs[1]);
        key(tabs[1], 'End');
        expect(selected()).toEqual(['where']);
        expect(document.activeElement).toBe(tabs[6]);
        key(tabs[6], 'ArrowRight');
        expect(selected()).toEqual(['home']);
        key(tabs[0], 'ArrowLeft');
        expect(selected()).toEqual(['where']);
        key(tabs[6], 'Home');
        expect(selected()).toEqual(['home']);
        expect(picked).toEqual(['chats', 'where', 'home', 'where', 'home']);
        expect(s.panes.get('home')?.hidden).toBe(false);
        expect([...s.panes.values()].filter((p) => !p.hidden)).toHaveLength(1);
        const subs = [...s.el.querySelectorAll<HTMLButtonElement>('.subtabs [role="tab"]')];
        key(subs[0], 'ArrowLeft');
        expect(s.sub).toBe('files');
        expect(picked.at(-1)).toBe('sub:files');
    });

    it('DW-2 the period, assistant and project selects post usage with the filters applied', () => {
        const { api, root } = mount();
        expect(api.posted).toContainEqual({ command: 'usage', period: 30 });
        window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'usage', usage: view(), partial: false } }));
        const sel = (label: string) => root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`) as HTMLSelectElement;
        expect([...sel('Project').options].map((o) => o.textContent)).toEqual(['All projects', 'api', 'web']);
        change(sel('Period'), '7');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 7 });
        change(sel('Assistant'), 'claude');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 7, assistants: ['claude'] });
        change(sel('Project'), 'api');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 7, assistants: ['claude'], project: 'api' });
        change(sel('Period'), 'today');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 'today', assistants: ['claude'], project: 'api' });
        expect((api.state as { filters: Filters }).filters).toEqual({ period: 'today', assistant: 'claude', project: 'api' });
    });
});

describe('narrow layout (SV-4)', () => {
    it('SV-T7 the sidebar block applies below 520 px only, and every selector in it matches an element the page renders', () => {
        const css = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'webview', 'chats.css'), 'utf8');
        const start = css.indexOf('@media (max-width: 519px) {');
        expect(start).toBeGreaterThan(0);
        expect(css.match(/@media \(max-width: 519px\)/g)).toHaveLength(1);
        const body = css.slice(start, css.indexOf('\n}', start));
        const rules = [...body.matchAll(/^\s{4}([^{\n]+?)\s*\{([^}]*)\}/gm)].map((r) => ({ selectors: r[1].split(',').map((x) => x.trim()), decl: r[2] }));
        expect(rules.length).toBeGreaterThanOrEqual(10);
        // The rules the sidebar needs: the tab bar wraps, the tiles take 2 columns, the charts scroll sideways.
        const decl = (sel: string): string => rules.find((r) => r.selectors.includes(sel))?.decl ?? '';
        expect(decl('.tabs')).toContain('flex-wrap: wrap');
        expect(decl('.tiles')).toContain('repeat(2, minmax(0, 1fr))');
        expect(decl('.chart')).toContain('overflow-x: auto');
        // Every selector targets something real (a wrong class name would silently style nothing).
        const { root } = mount(boot({ tab: 'activity' }));
        window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'usage', usage: view({ calendar: yearCalendar([['2026-03-01T12', 4]], 2026, 0) }), partial: false } }));
        for (const tab of ['home', 'ai', 'chats']) { root.querySelector<HTMLButtonElement>(`.tabs [data-tab="${tab}"]`)?.click(); }
        const missing = rules.flatMap((r) => r.selectors).filter((sel) => document.querySelector(sel) === null);
        expect(missing).toEqual([]);
    });
});

describe('renderHome', () => {
    it('DW-3 4 hero figures, the streak, the week comparison, the retention alert with its Export button, share and report', () => {
        const posted: WebviewMessage[] = [];
        const home = renderHome(document, view({ retention: { days: 30, fromSetting: false, soon: 2, past: 1 } }), (m) => posted.push(m), NOW);
        document.body.appendChild(home);
        const heroes = [...home.querySelectorAll<HTMLElement>('[data-hero]')];
        expect(heroes.map((h) => h.dataset.hero)).toEqual(['prompts', 'tokens', 'credits', 'codex']);
        const value = (k: string) => home.querySelector(`[data-hero="${k}"] .hero-value`)?.textContent;
        expect(value('prompts')).toBe('9');
        expect(value('tokens')).toBe(formatTokens(120_000));
        expect(value('credits')).toBe(credits(1.5));
        expect(value('codex')).toBe('—');
        expect(home.querySelector('.streak-text')?.textContent).toBe('2 days in a row, longest 5');
        expect([...home.querySelectorAll('.week-line')].map((p) => p.textContent)).toEqual([
            'Prompts 120 (+20 %; last week 100)',
            `Tokens ${formatTokens(1_250_000)} (+25 %; last week ${formatTokens(1_000_000)})`,
            `Copilot credits ${credits(37.5)} (+25 %; last week ${credits(30)})`,
            'Active days 5 (+25 %; last week 4)',
        ]);
        const alert = home.querySelector('.retention.alert');
        expect(alert).not.toBeNull();
        const exp = [...(alert?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Export these 3 to Markdown…');
        exp?.click();
        expect(posted.at(-1)).toEqual({ command: 'exportAtRisk' });
        const buttons = [...home.querySelectorAll<HTMLButtonElement>('.home-actions button')];
        expect(buttons.map((b) => b.textContent)).toEqual(['Share my week', 'Export report']);
        buttons[1].click();
        expect(posted.at(-1)).toEqual({ command: 'exportReport', includeProjects: false });
        (home.querySelector('#report-projects') as HTMLInputElement).click();
        buttons[1].click();
        expect(posted.at(-1)).toEqual({ command: 'exportReport', includeProjects: true });
        buttons[0].click();
        const img = home.querySelector<HTMLImageElement>('.card-preview img');
        expect(img?.getAttribute('src')?.startsWith('data:image/svg+xml;base64,')).toBe(true);
        expect(img?.alt).toContain('My AI coding week');
        [...home.querySelectorAll<HTMLButtonElement>('.card-preview button')].find((b) => b.textContent === 'Copy text')?.click();
        expect(posted.at(-1)).toEqual({ command: 'copyCardText' });
        // No retention due: no alert on Home.
        expect(renderHome(document, view({ retention: { days: 30, fromSetting: false, soon: 0, past: 0 } }), () => undefined, NOW).querySelector('.alert')).toBeNull();
    });
});

describe('renderHeatmap', () => {
    it('DW-4 168 cells with titles; the table twin\'s numbers equal the titles', () => {
        const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d * 7 + h) % 5));
        const f = renderHeatmap(document, grid);
        const cells = [...f.querySelectorAll('svg.heatmap-wide rect.heat')];
        expect(cells).toHaveLength(168);
        const rows = [...f.querySelectorAll('table tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
        expect(rows).toHaveLength(7);
        cells.forEach((c, i) => {
            const d = Math.floor(i / 24);
            const h = i % 24;
            const title = c.querySelector('title')?.textContent ?? '';
            const n = Number(/: (\d+) prompts?$/.exec(title)?.[1]);
            expect(n).toBe(grid[d][h]);
            expect(Number(rows[d][h + 1])).toBe(n);
            expect(c.getAttribute('data-v')).toBe(String(n));
            expect(c.getAttribute('class')).toBe(`heat l${n === 0 ? 0 : Math.ceil((n / 4) * 4)}`);
        });
        expect(rows.map((r) => r[0])).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    });
});

describe('renderCalendar', () => {
    it('DW-5 one cell per day; levels; table twin of the active days', () => {
        const cal = yearCalendar([['2026-03-01T12', 4], ['2026-07-04T12', 1], ['2026-12-31T12', 2]], 2026, 0);
        const f = renderCalendar(document, cal, { current: 0, longest: 1 });
        const cells = [...f.querySelectorAll('svg.calendar-full rect.heat')];
        expect(cells).toHaveLength(365);
        const byDate = new Map(cells.map((c) => [c.getAttribute('data-date'), c]));
        expect(byDate.get('2026-03-01')?.getAttribute('class')).toBe('heat l3');
        expect(byDate.get('2026-07-04')?.getAttribute('class')).toBe('heat l1');
        expect(byDate.get('2026-01-01')?.getAttribute('class')).toBe('heat l0');
        expect(byDate.get('2026-12-31')?.querySelector('title')?.textContent).toBe('2026-12-31: 2 prompts');
        expect([...f.querySelectorAll('table tbody tr')].map((tr) => tr.textContent)).toEqual(['2026-03-014', '2026-07-041', '2026-12-312']);
        expect(f.querySelector('.note')?.textContent).toBe('3 active days in 2026 · streak 0, longest 1');
    });
});

describe('renderFilesTouched', () => {
    it('DW-6 rows in the host\'s order; a file inside posts openFile with its index; one outside is plain text', () => {
        const posted: WebviewMessage[] = [];
        const files = [
            { path: 'src/upload.ts', edits: 7, chats: 2, inWorkspace: true },
            { path: '~/notes/<b>todo</b>.md', edits: 4, chats: 1, inWorkspace: false },
            { path: 'src/client.ts', edits: 2, chats: 2, inWorkspace: true },
        ];
        const c = renderFilesTouched(document, files, (m) => posted.push(m));
        const rows = [...c.querySelectorAll('tbody tr')];
        expect(rows.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent))).toEqual([['src/upload.ts', '7', '2'], ['~/notes/<b>todo</b>.md', '4', '1'], ['src/client.ts', '2', '2']]);
        expect(c.querySelectorAll('b')).toHaveLength(0);
        expect(rows[1].querySelector('button')).toBeNull();
        (rows[2].querySelector('button') as HTMLButtonElement).click();
        (rows[0].querySelector('button') as HTMLButtonElement).click();
        expect(posted).toEqual([{ command: 'openFile', index: 2 }, { command: 'openFile', index: 0 }]);
        expect(renderFilesTouched(document, [], () => undefined).textContent).toContain('No file edit recorded in this period.');
    });
});

describe('renderCreditsMonth', () => {
    it('DW-7 one bar per day with credits, in date order, "as recorded in your chat files"', () => {
        const days = [{ date: '2026-11-02', credits: 1.5 }, { date: '2026-11-10', credits: 2 }, { date: '2026-11-20', credits: 0.25 }];
        const f = renderCreditsMonth(document, days);
        expect(f.querySelectorAll('.bars rect')).toHaveLength(3);
        expect([...f.querySelectorAll('.bar-label')].map((t) => t.textContent)).toEqual(['2026-11-02', '2026-11-10', '2026-11-20']);
        expect(f.querySelector('figcaption')?.textContent).toBe(`Copilot credits this month: ${credits(3.75)}`);
        expect(f.textContent?.toLowerCase()).toContain('as recorded in your chat files');
        expect(renderCreditsMonth(document, []).textContent).toContain('No Copilot credits recorded this month.');
    });
});

describe('migrateSavedTab', () => {
    it('DW-8 stats → ai, chats → chats, anything else → home', () => {
        expect(migrateSavedTab('stats')).toBe('ai');
        expect(migrateSavedTab('chats')).toBe('chats');
        expect(migrateSavedTab('limits')).toBe('limits');
        expect(migrateSavedTab('nope')).toBe('home');
        expect(migrateSavedTab(undefined)).toBe('home');
        expect(migrateSavedTab(3)).toBe('home');
    });

    it('PN-L4 a page saved by 0.3.0 on its Stats tab opens on AI', () => {
        const { app, api, root } = mount(boot(), fakeApi({ tab: 'stats' }));
        expect(app.tab).toBe('ai');
        expect(root.querySelector<HTMLElement>('.pane-ai')?.hidden).toBe(false);
        expect(root.querySelector<HTMLElement>('.pane-home')?.hidden).toBe(true);
        expect(api.posted).toContainEqual({ command: 'stats', days: 30 });
        expect((api.state as { tab: string }).tab).toBe('ai');
    });
});

describe('dashboard progress (PB-2, PB-7)', () => {
    const USAGE = ['home', 'activity', 'ai', 'projects', 'limits'];
    const paneBar = (root: HTMLElement, t: string) => root.querySelector(`.pane-${t} > .lite-progress`) as HTMLElement | null;

    it('PB-T12 the scan bar in the status row and on every usage tab; slim above partial figures; none at the end', () => {
        const { app, root } = mount(boot({ tab: 'home' }));
        // before any progress: an indeterminate bar on each usage tab, no "Loading…" text
        for (const t of USAGE) { expect(paneBar(root, t)?.classList.contains('indeterminate')).toBe(true); }
        expect(root.textContent).not.toContain('Loading…');
        app.handle({ type: 'usageProgress', done: 10, total: 40, fromCache: 0, elapsedMs: 1000 });
        const status = root.querySelector('.status .progress') as HTMLElement;
        expect(status.hidden).toBe(false);
        expect(status.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
        for (const t of USAGE) {
            expect(paneBar(root, t)?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
            expect(paneBar(root, t)?.querySelector('.label')?.textContent).toBe('Reading 10 of 40 chats · 25 %');
        }
        app.handle({ type: 'usage', usage: view(), partial: true });
        for (const t of USAGE) { expect(paneBar(root, t)?.classList.contains('slim')).toBe(true); }
        expect(root.querySelector('.pane-home .hero, .pane-home [class*="hero"]')).not.toBeNull();
        app.handle({ type: 'usageProgress', done: 30, total: 40, fromCache: 0, elapsedMs: 3000 });
        for (const t of USAGE) { expect(paneBar(root, t)?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('75'); }
        app.handle({ type: 'usage', usage: view(), partial: false });
        for (const t of USAGE) { expect(paneBar(root, t)).toBeNull(); }
        expect(status.hidden).toBe(true);
    });

    it('PB-T12b the listing bar shows only when listing takes longer than BUSY_DELAY_MS', () => {
        vi.useFakeTimers();
        try {
            const { app, root } = mount(boot());
            const busy = root.querySelector('.status .busy') as HTMLElement;
            app.handle({ type: 'busy', what: 'listing', on: true });
            vi.advanceTimersByTime(BUSY_DELAY_MS - 1);
            app.handle({ type: 'busy', what: 'listing', on: false });
            vi.advanceTimersByTime(1000);
            expect(busy.hidden).toBe(true);
            app.handle({ type: 'busy', what: 'listing', on: true });
            vi.advanceTimersByTime(BUSY_DELAY_MS);
            expect(busy.hidden).toBe(false);
            expect(busy.querySelector('.label')?.textContent).toBe('Looking for chats…');
            app.handle({ type: 'busy', what: 'listing', on: false });
            expect(busy.hidden).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('0.4.2: version, narrow charts, partial Home, welcome, XM lines, Copy image (0.4.2)', () => {
    const cssText = (): string => fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'webview', 'chats.css'), 'utf8');
    const narrowBlock = (): string => { const c = cssText(); const i = c.indexOf('@media (max-width: 519px) {'); return c.slice(i, c.indexOf('\n}', i)); };
    const baseCss = (): string => { const c = cssText(); return c.slice(0, c.indexOf('@media (max-width: 519px) {')); };

    it('NX-T1 renderShell: the footer reads "Axyome Lite 0.4.2" with three public links (openLink), under every tab; the page has no name of its own', () => {
        const { root, api } = mount(boot({ version: '0.4.2' }));
        const f = root.querySelector('.lite-footer');
        expect(f?.querySelector('.footer-version')?.textContent).toBe('Axyome Lite 0.4.2');
        expect(f?.closest('.pane')).toBeNull();
        const links = [...(f?.querySelectorAll<HTMLButtonElement>('.footer-link') ?? [])];
        expect(links.map((b) => b.textContent)).toEqual(["What's new", '★ GitHub', 'Report a problem']);
        links.forEach((b) => b.click());
        const urls = api.posted.flatMap((m) => (m.command === 'openLink' ? [m.url] : []));
        expect(urls).toEqual(FOOTER_LINKS.map((l) => l[1]));
        expect(urls.every((u) => u.startsWith('https://github.com/axyome-ai/axyome-lite'))).toBe(true);
        // 0.4.5: the sidebar's title carries the name and the version (as Axyome XM); the page has no name of its own.
        expect(root.querySelector('.hdr-name')).toBeNull();
    });

    it('NX-T2 renderShell from an older host (no version): the footer says "Axyome Lite", and "undefined" appears nowhere', () => {
        const { root } = mount(boot());
        expect(root.querySelector('.footer-version')?.textContent).toBe('Axyome Lite');
        expect(root.querySelector('.hdr-name')).toBeNull();
        expect(document.body.innerHTML).not.toContain('undefined');
    });

    it('NX-T7 renderHeatmap: a wide copy (24 across) and a tall copy (7 across, 24 down) of the same cells; the narrow block shows only the tall one', () => {
        const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (d * 7 + h) % 5));
        const f = renderHeatmap(document, grid);
        const wide = f.querySelector('svg.heatmap-wide');
        const tall = f.querySelector('svg.heatmap-tall');
        const titles = (s: Element | null): string[] => [...(s?.querySelectorAll('rect.heat title') ?? [])].map((t) => t.textContent ?? '').sort();
        expect(titles(wide)).toHaveLength(168);
        expect(titles(tall)).toEqual(titles(wide));
        const vb = (s: Element | null): number[] => (s?.getAttribute('viewBox') ?? '').split(' ').map(Number);
        expect(vb(tall)[2]).toBeLessThan(vb(wide)[2]);
        expect(vb(tall)[3]).toBeGreaterThan(vb(wide)[3]);
        expect(baseCss()).toMatch(/\.chart svg\.heatmap-tall[^{]*\{ display: none; \}/);
        expect(narrowBlock()).toContain('.chart svg.heatmap-wide { display: none; }');
        expect(narrowBlock()).toMatch(/\.chart svg\.heatmap-tall \{ display: block;/);
        expect(narrowBlock()).not.toMatch(/svg\.heatmap[^-]/); // the heatmap no longer forces a sideways scroll
    });

    it('NX-T8 renderCalendar: a recent copy of exactly 26 week columns ending today, and "Show the whole year" swaps them', () => {
        const cal = yearCalendar([['2026-03-01T12', 4], ['2026-11-27T12', 1]], 2026, 0);
        const f = renderCalendar(document, cal, { current: 1, longest: 1 }, '2026-11-28');
        const recent = [...f.querySelectorAll('svg.calendar-recent rect.heat')];
        expect(new Set(recent.map((r) => r.getAttribute('x'))).size).toBe(26);
        expect(recent.at(-1)?.getAttribute('data-date')).toBe('2026-11-28');
        expect(f.querySelectorAll('svg.calendar-full rect.heat')).toHaveLength(365);
        const wrap = f.querySelector('.calendar-wrap') as HTMLElement;
        const toggle = f.querySelector<HTMLButtonElement>('.cal-toggle') as HTMLButtonElement;
        expect(toggle.textContent).toBe('Show the whole year');
        toggle.click();
        expect(wrap.classList.contains('show-full')).toBe(true);
        expect(toggle.textContent).toBe('Show the last 26 weeks');
        expect(baseCss()).toMatch(/\.chart svg\.calendar-recent[^{]*\{ display: none; \}/);
        expect(narrowBlock()).toContain('.chart svg.calendar-full { display: none; }');
        expect(cssText()).toContain('.chart .calendar-wrap.show-full svg.calendar-full { display: block; }');
    });

    it('NX-T9 renderHome while the first scan runs: "—" and "Counting…", no partial zero, share and report wait; then the numbers', () => {
        const partial = renderHome(document, view(), () => undefined, NOW, { partial: true });
        const values = [...partial.querySelectorAll('.hero-value')].map((x) => x.textContent);
        expect(values).toEqual(['—', '—', '—', '—']);
        expect([...partial.querySelectorAll('.hero-sub')].every((x) => x.textContent === 'Counting…')).toBe(true);
        expect(partial.querySelector('.streak-text')?.textContent).toBe('Counting…');
        expect(partial.textContent).not.toMatch(/longest 0|No streak/);
        expect([...partial.querySelectorAll<HTMLButtonElement>('.home-actions button')].every((b) => b.disabled)).toBe(true);
        const final = renderHome(document, view(), () => undefined, NOW, { partial: false });
        expect(final.querySelector('[data-hero="prompts"] .hero-value')?.textContent).toBe('9');
        expect([...final.querySelectorAll<HTMLButtonElement>('.home-actions button')].some((b) => b.disabled)).toBe(false);
    });

    it('NX-T10 start with boot.welcome: the card names the chats per assistant; "Got it" posts welcomeDone, removes it, and it stays gone', () => {
        const rows = [
            { id: 'copilot:a', assistant: 'copilot' as const, mtimeMs: 1, size: 1 },
            { id: 'copilot:b', assistant: 'copilot' as const, mtimeMs: 1, size: 1 },
            { id: 'claude:c', assistant: 'claude' as const, mtimeMs: 1, size: 1 },
        ];
        const { root, api } = mount(boot({ welcome: true, sessions: rows }));
        const send = (): void => { window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'usage', usage: view(), partial: false } })); };
        send();
        const card = root.querySelector('.welcome');
        expect(card?.querySelector('.welcome-found')?.textContent).toContain('3 chats on this computer: 2 Copilot, 1 Claude Code');
        expect([...(card?.querySelectorAll<HTMLElement>('[data-tab]') ?? [])].map((b) => b.dataset.tab)).toEqual(['chats', 'limits', 'where']);
        card?.querySelector<HTMLButtonElement>('.welcome-done')?.click();
        expect(api.posted.some((m) => m.command === 'welcomeDone')).toBe(true);
        expect(root.querySelector('.welcome')).toBeNull();
        expect((api.state as { welcomeDismissed?: boolean }).welcomeDismissed).toBe(true);
        send();
        expect(root.querySelector('.welcome')).toBeNull();
        // Without the flag (any later page): no card at all.
        const later = mount(boot({ sessions: rows }));
        window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'usage', usage: view(), partial: false } }));
        expect(later.root.querySelector('.welcome')).toBeNull();
    });

    it('NX-T11 one XM line in Files, Limits (with retention), AI Overview and Home, each posting xm; the Where panel; never two in one pane', () => {
        const posted: WebviewMessage[] = [];
        const files = renderFilesTouched(document, view().topFiles, (m) => posted.push(m));
        expect(files.querySelectorAll('.xm-link')).toHaveLength(1);
        files.querySelector<HTMLButtonElement>('.xm-link')?.click();
        expect(posted).toEqual([{ command: 'xm' }]);
        const limits = renderLimits(document, view({ retention: { days: 30, fromSetting: false, soon: 0, past: 0 } }), () => undefined, NOW, true);
        expect([...limits.querySelectorAll('.xm-link')].map((b) => b.textContent)).toEqual([`${XM_LINES.retention}: open Axyome XM`]);
        expect(renderLimits(document, view(), () => undefined, NOW).querySelectorAll('.xm-link')).toHaveLength(0);

        const { root, api } = mount(boot({ tab: 'home' }));
        window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'usage', usage: view({ retention: { days: 30, fromSetting: false, soon: 0, past: 0 } }), partial: false } }));
        window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'where', markdown: '# Where are my chats?' } }));
        const panes = [...root.querySelectorAll<HTMLElement>('.pane, .subpane')];
        for (const p of panes) {
            const own = [...p.querySelectorAll('.xm-link')].filter((x) => x.closest('.pane, .subpane') === p);
            expect(own.length).toBeLessThanOrEqual(1);
        }
        expect(root.querySelectorAll('.sub-overview .xm-link')).toHaveLength(1);
        expect(root.querySelectorAll('.pane-home .xm-link')).toHaveLength(1);
        const panel = root.querySelector('.pane-where .lite-xm');
        expect(panel?.querySelector('h3')?.textContent).toBe('Axyome Lite and Axyome XM');
        expect(panel?.textContent).toContain('Searches every chat');
        panel?.querySelector<HTMLButtonElement>('button.action')?.click();
        expect(api.posted.filter((m) => m.command === 'xm')).toHaveLength(1);
        // The claims about XM are the README's: each listed item appears in the README's XM paragraph.
        const readme = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8').toLowerCase();
        for (const li of [...(panel?.querySelectorAll('.lite-xm-cols > div:nth-child(2) li') ?? [])]) {
            const words = (li.textContent ?? '').toLowerCase().replace(/^(records|searches|replays|shows|gives)/, (w) => w.slice(0, -1));
            expect(readme).toContain(words.split(' ').slice(1, 4).join(' '));
        }
    });

    it('NX-T13 copyCardImage: one image/png item to the clipboard; any missing piece or failure points to "Save image…"', async () => {
        const written: unknown[][] = [];
        const clip = { write: async (items: unknown[]) => { written.push(items); } };
        const png = async (): Promise<Blob | undefined> => new Blob(['x'], { type: 'image/png' });
        const item = (b: Blob): unknown => ({ 'image/png': b });
        expect(await copyCardImage(png, clip, item)).toBe(COPIED);
        expect(written).toHaveLength(1);
        expect(written[0]).toHaveLength(1);
        expect(((written[0][0] as Record<string, Blob>)['image/png']).type).toBe('image/png');
        expect(await copyCardImage(png, undefined, item)).toBe(COPY_FALLBACK);
        expect(await copyCardImage(png, clip, undefined)).toBe(COPY_FALLBACK);
        expect(await copyCardImage(async () => undefined, clip, item)).toBe(COPY_FALLBACK);
        expect(await copyCardImage(png, { write: async () => { throw new Error('denied'); } }, item)).toBe(COPY_FALLBACK);
        expect(COPY_FALLBACK).toContain('Save image…');
    });
});
