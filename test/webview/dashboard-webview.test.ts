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
import { renderHome } from '../../src/webview/home';
import { renderCreditsMonth } from '../../src/webview/limits';
import { BUSY_DELAY_MS, start, type VsApi } from '../../src/webview/main';
import { ALL, migrateSavedTab, renderShell, type Filters } from '../../src/webview/shell';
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
        const cells = [...f.querySelectorAll('rect.heat')];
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
        const cells = [...f.querySelectorAll('rect.heat')];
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
