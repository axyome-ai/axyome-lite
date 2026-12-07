// @vitest-environment jsdom
/** MD-D*, LS-*, RD-*, CH-*, ST-*, UW-1…UW-7: the Chats panel page, rendered in jsdom with a recording VS Code API. */
import { beforeEach, describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/render/md-blocks';
import type { Boot, ChatPage, SessionRow, StatsData, UsageView, WebviewMessage } from '../../src/vscode/chats-protocol';
import { BAR_W, renderBars, renderPerDay } from '../../src/webview/charts';
import { applyFilter, createList, dayBucket, NO_FILTER } from '../../src/webview/list';
import { start, type VsApi } from '../../src/webview/main';
import { renderBlocks } from '../../src/webview/md-dom';
import { RETENTION_DOCS_URL, renderCodexLimits, renderModels, renderProjects, renderRetention, renderTokensByAssistant, renderUsage } from '../../src/webview/usage';

const NOW = new Date(2026, 10, 28, 10, 0, 0).getTime();
const DAY = 24 * 3600 * 1000;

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

const rows: SessionRow[] = [
    { id: 'claude:aaaa1111-x', assistant: 'claude', project: 'api', title: 'Fix the flaky upload test', mtimeMs: NOW - 3600_000, size: 1200 },
    { id: 'codex:bbbb2222-x', assistant: 'codex', project: 'api', title: 'Add upload retry to the client', mtimeMs: NOW - 2 * 3600_000, size: 800 },
    { id: 'copilot:cccc3333-x', assistant: 'copilot', project: 'web', title: 'Rename the settings page', mtimeMs: NOW - DAY, size: 300 },
    { id: 'codex:dddd4444-x', assistant: 'codex', project: 'cli', mtimeMs: NOW - 10 * DAY, size: 50 },
];

const boot = (over: Partial<Boot> = {}): Boot => ({ tab: 'chats', sessions: rows, days: 30, redact: true, ...over });

function mount(b: Boot = boot(), api = fakeApi()) {
    document.body.textContent = '';
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const a = start(document, window, api, b, () => NOW);
    return { app: a, api, root: app };
}

const page = (over: Partial<ChatPage> = {}): ChatPage => ({
    type: 'chat', id: 'claude:aaaa1111-x', title: 'Fix the flaky upload test', assistant: 'claude', project: 'api', size: 1200,
    turns: [
        { role: 'user', text: 'Why does it fail?' },
        { role: 'assistant', text: 'Because:\n\n```ts\nawait upload();\n```', tools: ['Read src/upload.ts', 'Bash npm test'] },
    ],
    from: 0, more: true, total: 120, ...over,
});

const stats = (over: Partial<StatsData> = {}): StatsData => ({
    days: 30,
    perAssistant: { copilot: 13, claude: 40, codex: 30 },
    storage: { copilot: 300_000, claude: 13_000_000, codex: 3_200_000 },
    perDayByAssistant: Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, copilot: i % 2, claude: i % 3, codex: i % 4 === 0 ? 2 : 0 })),
    largest: [
        { id: 'claude:aaaa1111-x', assistant: 'claude', size: 5_000_000, title: 'Fix the flaky upload test' },
        { id: 'codex:bbbb2222-x', assistant: 'codex', size: 2_000_000, title: '<b>x</b>' },
    ],
    ...over,
});

/** A Usage tab message, written by hand so every figure below is known. */
const usageView = (over: Partial<UsageView> = {}): UsageView => ({
    period: 7, label: 'Last 7 days', from: '2026-11-21T00:00:00.000Z', to: '2026-11-28T10:00:00.000Z', assistants: ['copilot', 'claude', 'codex'],
    tiles: { prompts: 120, requests: 340, toolCalls: 410, activeDays: 5, tokens: 1_250_000, credits: 37.5 },
    deltas: { prompts: 12, requests: -8, toolCalls: 0, activeDays: 'new', tokens: null, credits: 25 },
    perDay: Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${22 + i}`, copilot: i, claude: 2 * i, codex: 1, toolCalls: 10 * i })),
    byAssistant: {
        claude: { input: 1000, output: 2000, cacheRead: 900_000, cacheWrite: 47_000, total: 950_000, requests: 200 },
        codex: { input: 50_000, output: 10_000, cacheRead: 140_000, cacheWrite: 0, total: 200_000, requests: 90 },
        copilot: { input: 90_000, output: 10_000, cacheRead: 0, cacheWrite: 0, total: 100_000, requests: 50 },
    },
    models: [
        { assistant: 'codex', model: 'codex-model-a', requests: 90, input: 50_000, output: 10_000, cacheRead: 140_000, cacheWrite: 0, total: 200_000, cacheHit: 140 / 190, credits: null },
        { assistant: 'copilot', model: 'copilot/model-a', requests: 50, input: 90_000, output: 10_000, cacheRead: 0, cacheWrite: 0, total: 100_000, cacheHit: null, credits: 37.5 },
        { assistant: 'claude', model: 'claude-model-a', requests: 200, input: 1000, output: 2000, cacheRead: 900_000, cacheWrite: 47_000, total: 950_000, cacheHit: 900 / 901, credits: null },
    ],
    projects: [
        { project: 'api', chats: 4, prompts: 80, tokens: 900_000, credits: null, lastActive: '2026-11-28T09:00:00.000Z' },
        { project: '<i>web</i>', chats: 2, prompts: 40, tokens: 350_000, credits: 37.5, lastActive: '2026-11-27T09:00:00.000Z' },
    ],
    topChats: [{ id: 'claude:aaaa1111-x', assistant: 'claude', title: 'Fix the flaky upload test', project: 'api', tokens: 700_000, credits: null }],
    topBy: 'tokens',
    tools: [{ assistant: 'claude', name: 'Bash', calls: 300, errors: 15, failurePct: 5 }, { assistant: 'codex', name: 'shell', calls: 110, errors: null, failurePct: null }],
    coverage: ['Copilot credits found in 1 of 2 chats in this period; older Copilot chats did not record them.'],
    chats: 6,
    heatmap: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h === 9 ? d + 1 : 0))),
    calendar: { year: 2026, days: [{ date: '2026-11-27', prompts: 3, level: 2 }, { date: '2026-11-28', prompts: 9, level: 4 }], activeDays: 2, prompts: 12 },
    streak: { current: 2, longest: 5 },
    creditsMonth: [{ date: '2026-11-20', credits: 1.5 }, { date: '2026-11-27', credits: 36 }],
    topFiles: [{ path: 'src/upload.ts', edits: 7, chats: 2, inWorkspace: true }, { path: '~/notes/todo.md', edits: 2, chats: 1, inWorkspace: false }],
    projectSpark: { api: Array.from({ length: 30 }, (_, i) => (i % 5 === 0 ? 3 : 0)) },
    home: {
        today: { prompts: 9, requests: 20, toolCalls: 30, activeDays: 1, tokens: 120_000, credits: 1.5 },
        yesterday: { prompts: 3, requests: 8, toolCalls: 10, activeDays: 1, tokens: 40_000, credits: null },
        week: { prompts: 120, requests: 340, toolCalls: 410, activeDays: 5, tokens: 1_250_000, credits: 37.5 },
        lastWeek: { prompts: 100, requests: 300, toolCalls: 400, activeDays: 4, tokens: 1_000_000, credits: 30 },
        spark14: Array.from({ length: 14 }, (_, i) => i),
        todayBy: { copilot: { prompts: 2, tokens: 20_000, credits: 1.5 }, claude: { prompts: 5, tokens: 90_000, credits: null }, codex: { prompts: 2, tokens: 10_000, credits: null } },
    },
    projectNames: ['api', '<i>web</i>'],
    updatedAt: new Date(2026, 10, 28, 9, 41).getTime(),
    cacheBytes: 1_200_000,
    ...over,
});

beforeEach(() => { document.body.textContent = ''; });

describe('md-dom', () => {
    it('MD-D1 raw HTML in a chat stays text: no img, no script', () => {
        const src = '<img src=x onerror=alert(1)><script>x</script>';
        const box = document.createElement('div');
        box.appendChild(renderBlocks(document, parseMarkdown(src)));
        expect(box.querySelectorAll('img, script').length).toBe(0);
        expect(box.querySelectorAll('p')).toHaveLength(1);
        expect(box.querySelector('p')?.textContent).toBe(src);
        // The same HTML inside an inline code span, a code block and its language label stays text too.
        const more = document.createElement('div');
        more.appendChild(renderBlocks(document, parseMarkdown(`\`${src}\`\n\n\`\`\`<b>x</b>\n${src}\n\`\`\``)));
        expect(more.querySelectorAll('img, script, b').length).toBe(0);
        expect(more.querySelector('p code')?.textContent).toBe(src);
        expect(more.querySelector('pre code')?.textContent).toBe(src);
    });

    it('MD-D2 table, nested list, task list, quote and code block', () => {
        const md = '| a | b |\n|:--|--:|\n| 1 | 2 |\n\n- one\n  - nested\n- [ ] todo\n- [x] done\n\n> quoted\n\n```py\nprint(1)\n```';
        const box = document.createElement('div');
        let copied = -1;
        box.appendChild(renderBlocks(document, parseMarkdown(md), { onCopyCode: (n) => { copied = n; } }));
        const ths = box.querySelectorAll('th');
        expect([...ths].map((t) => t.className)).toEqual(['al-left', 'al-right']);
        expect(box.querySelector('ul ul li')?.textContent).toBe('nested');
        expect([...box.querySelectorAll('.md-check')].map((c) => c.textContent)).toEqual(['☐ ', '☑ ']);
        expect(box.querySelectorAll('input')).toHaveLength(0);
        expect(box.querySelector('blockquote')?.textContent).toBe('quoted');
        expect(box.querySelector('pre > code')?.textContent).toBe('print(1)');
        expect(box.querySelector('.md-lang')?.textContent).toBe('py');
        (box.querySelector('.md-copy') as HTMLButtonElement).click();
        expect(copied).toBe(0);
    });

    it('MD-D3 a link has no href; a click asks the extension', () => {
        const box = document.createElement('div');
        const asked: string[] = [];
        box.appendChild(renderBlocks(document, parseMarkdown('see [docs](https://a.example/d)'), { onLink: (u) => asked.push(u) }));
        const a = box.querySelector('a') as HTMLAnchorElement;
        expect(a.hasAttribute('href')).toBe(false);
        expect(a.textContent).toBe('docs');
        a.click();
        expect(asked).toEqual(['https://a.example/d']);
    });

    it('MD-D4 an image is never loaded; its alt text shows', () => {
        const box = document.createElement('div');
        box.appendChild(renderBlocks(document, parseMarkdown('![logo](https://x/a.png)')));
        expect(box.querySelectorAll('img')).toHaveLength(0);
        expect(box.textContent).toBe('[image: logo]');
    });
});

describe('list', () => {
    it('LS-1 filter on title + Codex chip: only matching rows; empty groups hidden; count line', () => {
        expect(applyFilter(rows, { text: 'upload', assistant: 'codex', range: 0 }, NOW).map((r) => r.id)).toEqual(['codex:bbbb2222-x']);
        const opened: string[] = [];
        const list = createList(document, rows, NO_FILTER, { now: () => NOW, onOpen: (id) => opened.push(id) });
        list.setFilter({ text: 'upload', assistant: 'codex', range: 0 });
        expect([...list.el.querySelectorAll('.row')].map((r) => (r as HTMLElement).dataset.id)).toEqual(['codex:bbbb2222-x']);
        expect([...list.el.querySelectorAll('.group')].map((g) => g.textContent)).toEqual(['TODAY']);
        expect(list.el.querySelector('.count')?.textContent).toBe('1 of 4 chats · titles 3/4');
        expect(applyFilter(rows, { text: '', assistant: 'all', range: 7 }, NOW)).toHaveLength(3);
    });

    it('LS-2 day buckets in local days', () => {
        expect(dayBucket(NOW - 3600_000, NOW)).toBe('TODAY');
        expect(dayBucket(NOW - DAY, NOW)).toBe('YESTERDAY');
        expect(dayBucket(NOW - 6 * DAY, NOW)).toBe('LAST 7 DAYS');
        expect(dayBucket(NOW - 20 * DAY, NOW)).toBe('LAST 30 DAYS');
        expect(dayBucket(NOW - 40 * DAY, NOW)).toBe('OLDER');
    });

    it('LS-3 keyboard: ↓ ↓ Enter opens the second row', () => {
        const opened: string[] = [];
        const list = createList(document, rows, NO_FILTER, { now: () => NOW, onOpen: (id) => opened.push(id) });
        const box = list.el.querySelector('.rows') as HTMLElement;
        for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) { box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); }
        expect(opened).toEqual(['codex:bbbb2222-x']);
    });

    it('LS-4 titles arriving later relabel the rows and re-apply the filter', () => {
        const list = createList(document, rows, { ...NO_FILTER, text: 'parser' }, { now: () => NOW, onOpen: () => undefined });
        expect(list.el.querySelectorAll('.row')).toHaveLength(0);
        list.onTitles({ 'codex:dddd4444-x': 'Parser tests' });
        const shown = [...list.el.querySelectorAll('.row')];
        expect(shown).toHaveLength(1);
        expect(shown[0].querySelector('.row-title')?.textContent).toBe('Parser tests');
    });
});

describe('#369 project names', () => {
    it('PJ-T4 onTitles fills a Claude Code project and the filter finds it', () => {
        const claude: SessionRow = { id: 'claude:eeee5555-x', assistant: 'claude', title: 'Build script walkthrough', mtimeMs: NOW - 600_000, size: 10 };
        const list = createList(document, [claude], { ...NO_FILTER, text: 'demo' }, { now: () => NOW, onOpen: () => undefined });
        expect(list.el.querySelectorAll('.row')).toHaveLength(0);
        list.onTitles({}, { 'claude:eeee5555-x': 'demo-repo' });
        const row = list.el.querySelector('.row') as HTMLElement;
        expect(row.querySelector('.row-meta')?.textContent?.startsWith('Claude Code · demo-repo · ')).toBe(true);
    });
});

describe('reader', () => {
    it('RD-1 turns, folded tool calls and "show next turns"', () => {
        const { app, api, root } = mount();
        (root.querySelector('.row') as HTMLElement).click();
        app.handle(page());
        expect(root.querySelectorAll('.turn.user')).toHaveLength(1);
        expect(root.querySelectorAll('.turn.assistant')).toHaveLength(1);
        const tools = root.querySelector('details.tools') as HTMLDetailsElement;
        expect(tools.open).toBe(false);
        expect(tools.querySelector('summary')?.textContent).toBe('2 tool calls (Read, Bash)');
        (root.querySelector('.reader .more') as HTMLButtonElement).click();
        expect(api.posted.at(-1)).toEqual({ command: 'open', id: 'claude:aaaa1111-x', fromTurn: 2 });
        app.handle(page({ from: 2, more: false, turns: [{ role: 'user', text: 'and now?' }] }));
        expect(root.querySelectorAll('.turn')).toHaveLength(3);
        expect(root.querySelector('.reader .more')).toBeNull();
    });

    it('RD-2 every reader button sends one message with the open id', () => {
        const { app, api, root } = mount();
        (root.querySelector('.row') as HTMLElement).click();
        app.handle(page());
        api.posted.length = 0;
        for (const b of root.querySelectorAll<HTMLButtonElement>('.reader .actions .action')) { b.click(); }
        expect(api.posted).toEqual([
            { command: 'export', id: 'claude:aaaa1111-x' },
            { command: 'copy', id: 'claude:aaaa1111-x' },
            { command: 'source', id: 'claude:aaaa1111-x' },
            { command: 'preview', id: 'claude:aaaa1111-x' },
            { command: 'xm' },
        ]);
        (root.querySelector('.md-copy') as HTMLButtonElement).click();
        expect(api.posted.at(-1)).toEqual({ command: 'copyCode', id: 'claude:aaaa1111-x', turn: 1, block: 0 });
    });

    it('RD-3 the open chat is saved; a reloaded page asks for it again', () => {
        const first = mount();
        (first.root.querySelector('.row') as HTMLElement).click();
        const saved = first.api.state;
        expect((saved as { openId?: string }).openId).toBe('claude:aaaa1111-x');
        const again = mount(boot(), fakeApi(saved));
        expect(again.api.posted[0]).toEqual({ command: 'ready', restoredId: 'claude:aaaa1111-x' });
    });
});

describe('charts', () => {
    it('CH-1 chats per day: one column group per day, a title per segment, a 3-entry legend', () => {
        const days = stats().perDayByAssistant;
        const f = renderPerDay(document, days);
        expect(f.querySelectorAll('g.day')).toHaveLength(30);
        const titles = [...f.querySelectorAll('rect > title')].map((t) => t.textContent);
        const expected = days.flatMap((d) => (['copilot', 'claude', 'codex'] as const).filter((a) => d[a] > 0).map((a) => `${d.date}: ${{ copilot: 'Copilot', claude: 'Claude Code', codex: 'Codex' }[a]} ${d[a]}`));
        expect(titles).toEqual(expected);
        expect(f.querySelectorAll('.legend-item')).toHaveLength(3);
    });

    it('CH-2 bars: largest first, widths proportional, values as text', () => {
        const f = renderBars(document, 'Chats by assistant', [
            { label: 'Copilot', value: 13, display: '13' }, { label: 'Claude Code', value: 40, display: '40' }, { label: 'Codex', value: 30, display: '30' },
        ]);
        expect([...f.querySelectorAll('.bar-label')].map((t) => t.textContent)).toEqual(['Claude Code', 'Codex', 'Copilot']);
        const widths = [...f.querySelectorAll('rect')].map((r) => Number(r.getAttribute('width')));
        expect(widths[0]).toBe(BAR_W);
        expect(widths[1]).toBeCloseTo(BAR_W * 30 / 40, 1);
        expect([...f.querySelectorAll('.bar-value')].map((t) => t.textContent)).toEqual(['40', '30', '13']);
    });

    it('CH-4 a bar in "Largest chats" opens that chat in the Chats tab', () => {
        const { app, api, root } = mount(boot({ tab: 'ai' }));
        app.handle({ type: 'stats', stats: stats() });
        (root.querySelector('.sub-overview .clickable') as SVGGElement).dispatchEvent(new Event('click', { bubbles: true }));
        expect(api.posted.at(-1)).toEqual({ command: 'open', id: 'claude:aaaa1111-x', fromTurn: 0 });
        expect(app.tab).toBe('chats');
    });
});

describe('stats tab', () => {
    it('ST-1 "Show as table" shows the same numbers as the chart', () => {
        const { app, root } = mount(boot({ tab: 'ai' }));
        app.handle({ type: 'stats', stats: stats() });
        // 0.4.0: the chats figures sit in AI › Overview, under the usage cards once those arrive.
        app.handle({ type: 'usage', usage: usageView(), partial: false });
        const figs = [...root.querySelectorAll<HTMLElement>('.sub-overview .stats figure.chart')];
        expect(figs).toHaveLength(3);
        // They count every chat, not the selected period, and their titles say so (seen on the 0.4.0 screenshots).
        expect(figs.map((f) => f.textContent ?? '').map((t) => /all chats|any date/.test(t))).toEqual([true, true, true]);
        const bars = figs[0];
        const table = bars.querySelector('table') as HTMLTableElement;
        expect(table.hidden).toBe(true);
        (bars.querySelector('.link-button') as HTMLButtonElement).click();
        expect(table.hidden).toBe(false);
        const cells = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
        expect(cells).toEqual([['Claude Code', '40'], ['Codex', '30'], ['Copilot', '13']]);
        const svgTitles = [...bars.querySelectorAll('rect > title')].map((t) => t.textContent);
        expect(svgTitles).toEqual(['Claude Code: 40', 'Codex: 30', 'Copilot: 13']);
    });

    it('ST-2 opening the AI tab asks for usage and stats; the header selects ask for a period and one assistant; Rebuild', () => {
        const { api, root } = mount(boot({ tab: 'ai' }));
        expect(api.posted).toContainEqual({ command: 'stats', days: 30 });
        expect(api.posted).toContainEqual({ command: 'usage', period: 30 });
        const pick = (label: string, value: string): void => {
            const sel = root.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
            sel.value = value;
            sel.dispatchEvent(new Event('change'));
        };
        pick('Period', '90');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 90 });
        pick('Period', 'today');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 'today' });
        pick('Assistant', 'copilot');
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 'today', assistants: ['copilot'] });
        (root.querySelector('.status .link-button') as HTMLButtonElement).click();
        expect(api.posted.at(-1)).toEqual({ command: 'usage', period: 'today', assistants: ['copilot'], rebuild: true });
    });

    it('ST-2b a days setting of 7 opens the tab on 7 days; -1 on all', () => {
        expect(mount(boot({ tab: 'home', days: 7 })).api.posted).toContainEqual({ command: 'usage', period: 7 });
        expect(mount(boot({ tab: 'home', days: -1 })).api.posted).toContainEqual({ command: 'usage', period: 'all' });
    });

    it('ST-3 a chat title with markup is shown as text', () => {
        const { app, root } = mount(boot({ tab: 'ai' }));
        app.handle({ type: 'stats', stats: stats() });
        app.handle({ type: 'usage', usage: usageView(), partial: false });
        const pane = root.querySelector('.pane-ai') as HTMLElement;
        expect(pane.querySelectorAll('b')).toHaveLength(0);
        expect([...pane.querySelectorAll('.bar-label')].some((t) => t.textContent === '<b>x</b>')).toBe(true);
    });

    it('ST-5 no chats: "No chats found." and a way to the Where tab', () => {
        const { app, api, root } = mount(boot({ tab: 'ai', sessions: [] }));
        app.handle({ type: 'stats', stats: stats({ perAssistant: { copilot: 0, claude: 0, codex: 0 }, largest: [] }) });
        app.handle({ type: 'usage', usage: usageView(), partial: false });
        const pane = root.querySelector('.pane-ai') as HTMLElement;
        expect(pane.textContent).toContain('No chats found.');
        (pane.querySelector('[data-tab="where"]') as HTMLButtonElement).click();
        expect(app.tab).toBe('where');
        expect(api.posted.at(-1)).toEqual({ command: 'where' });
    });
});

describe('usage tab', () => {
    const NOW_USAGE = Date.parse('2026-11-28T10:00:00.000Z');

    it('UW-1 six tiles with their deltas; the Copilot credits tile shows the GitHub rate; coverage lines; names stay text', () => {
        const posted: WebviewMessage[] = [];
        const body = renderUsage(document, usageView(), (m) => posted.push(m), NOW_USAGE);
        const tiles = [...body.querySelectorAll<HTMLElement>('[data-tile]')];
        expect(tiles.map((t) => t.dataset.tile)).toEqual(['prompts', 'requests', 'toolCalls', 'activeDays', 'tokens', 'credits']);
        const delta = (k: string): string | undefined => body.querySelector(`[data-tile="${k}"] .tile-delta`)?.textContent ?? undefined;
        expect([delta('prompts'), delta('requests'), delta('toolCalls'), delta('activeDays'), delta('tokens'), delta('credits')])
            .toEqual(['+12 % vs previous 7 days', '−8 % vs previous 7 days', 'same as previous 7 days', 'new vs previous 7 days', undefined, '+25 % vs previous 7 days']);
        expect(body.querySelector('[data-tile="prompts"] .tile-value')?.textContent).toBe('120');
        expect(body.querySelector('[data-tile="credits"] .tile-value')?.textContent).toBe('37.5');
        expect(body.querySelector('[data-tile="credits"] .tile-note')?.textContent).toBe('≈ $0.38 · 1 credit = $0.01 (GitHub)');
        expect([...body.querySelectorAll('.coverage li')].map((l) => l.textContent)).toEqual(['Copilot credits found in 1 of 2 chats in this period; older Copilot chats did not record them.']);
        expect(body.querySelectorAll('i, b, script')).toHaveLength(0);
        expect(body.textContent).toContain('<i>web</i>');
        const none = renderUsage(document, usageView({ tiles: { ...usageView().tiles, credits: null } }), () => undefined, NOW_USAGE);
        expect(none.querySelector('[data-tile="credits"] .tile-value')?.textContent).toBe('—');
        expect(none.querySelector('[data-tile="credits"] .tile-note')?.textContent).toBe('not recorded in this period');
        expect(posted).toEqual([]);
    });

    it('UW-2 progress, then a partial render keeps it, then the final render removes it and shows the update line', () => {
        const { app, root } = mount(boot({ tab: 'ai' }));
        app.handle({ type: 'usageProgress', done: 5, total: 20, fromCache: 3 });
        const progress = root.querySelector('.status .progress') as HTMLElement;
        expect(progress.hidden).toBe(false);
        // 0.4.1 (PB-2): a bar with the percent; the words come from progressText.
        expect(progress.textContent).toBe('Reading 5 of 20 chats (3 from cache) · 25 %');
        expect(progress.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
        app.handle({ type: 'usage', usage: usageView(), partial: true });
        expect(root.querySelectorAll('.sub-overview [data-tile]')).toHaveLength(6);
        expect(progress.hidden).toBe(false);
        expect(root.querySelector('.status .updated')?.textContent).toBe('');
        app.handle({ type: 'usage', usage: usageView({ cacheNote: 'rebuilt' }), partial: false });
        expect(progress.hidden).toBe(true);
        // No bar left on the five usage tabs (Where and the chat counts have their own, until asked for).
        expect(root.querySelectorAll(['home', 'activity', 'ai', 'projects', 'limits'].map((t) => `.pane-${t} > .lite-progress`).join(', '))).toHaveLength(0);
        expect(root.querySelector('.status .updated')?.textContent).toBe('Updated 09:41 · 6 chats with usage · cache 1.1 MB · Rebuilt the usage cache');
        expect(root.querySelector('.pane-home')?.textContent).not.toContain('Loading…');
        app.handle({ type: 'usage', usage: usageView({ cacheNote: 'upgraded' }), partial: false });
        expect(root.querySelector('.status .updated')?.textContent).toContain('Usage cache upgraded');
    });

    it('UW-3 models: rows sorted by tokens; the table twin gives the same numbers as the SVG titles; Copilot has no cache split', () => {
        const f = renderModels(document, usageView().models);
        expect([...f.querySelectorAll('.bar-label')].map((t) => t.textContent)).toEqual(['claude-model-a', 'codex-model-a', 'copilot/model-a']);
        const titles = [...f.querySelectorAll('rect > title')].map((t) => t.textContent);
        const rowsOf = [...f.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? ''));
        expect(rowsOf.map((r) => `${r[1]}: ${r[9]}`)).toEqual(titles);
        const copilot = rowsOf.find((r) => r[1] === 'copilot/model-a') as string[];
        expect([copilot[5], copilot[6], copilot[7], copilot[8]]).toEqual(['—', '—', '—', '37.5']);
        expect(rowsOf.find((r) => r[1] === 'codex-model-a')?.[7]).toBe('74 %');
    });

    it('UW-4 tokens by assistant: 3 stacked bars, one rect per non-zero part; the Copilot note only when Copilot is shown', () => {
        const f = renderTokensByAssistant(document, usageView().byAssistant);
        const rowsOf = [...f.querySelectorAll('g.token-row')];
        expect(rowsOf.map((g) => g.querySelector('.bar-label')?.textContent)).toEqual(['Copilot', 'Claude Code', 'Codex']);
        expect(rowsOf.map((g) => g.querySelectorAll('rect').length)).toEqual([2, 4, 3]);
        expect(f.textContent).toContain('Copilot records no cache split');
        const noCopilot = renderTokensByAssistant(document, { ...usageView().byAssistant, copilot: null });
        expect(noCopilot.querySelectorAll('g.token-row')).toHaveLength(2);
        expect(noCopilot.textContent).not.toContain('Copilot records no cache split');
    });

    it('UW-5 a project row (click or Enter) posts filterProject; a top chat posts openChat', () => {
        const posted: WebviewMessage[] = [];
        const c = renderProjects(document, usageView().projects, (m) => posted.push(m));
        const trs = [...c.querySelectorAll<HTMLElement>('tbody tr')];
        trs[1].click();
        trs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(posted).toEqual([{ command: 'filterProject', project: '<i>web</i>' }, { command: 'filterProject', project: 'api' }]);
        expect(c.querySelectorAll('i')).toHaveLength(0);
        const body = renderUsage(document, usageView(), (m) => posted.push(m), NOW_USAGE);
        (body.querySelector('.top-chats li') as HTMLElement).click();
        expect(posted.at(-1)).toEqual({ command: 'openChat', id: 'claude:aaaa1111-x' });
    });

    it('UW-6 Codex limits: a window already reset says so; the other shows its use; "As of the last Codex turn"', () => {
        const c = renderCodexLimits(document, {
            at: '2026-11-28T08:00:00.000Z', plan: 'plus',
            windows: [{ minutes: 300, usedPercent: 80, resetsAt: '2026-11-28T09:00:00.000Z' }, { minutes: 10_080, usedPercent: 41, resetsAt: '2026-12-01T00:00:00.000Z' }],
        }, NOW_USAGE);
        const lines = [...c.querySelectorAll('.limit > div:first-child')].map((d) => d.textContent ?? '');
        expect(lines[0]).toMatch(/^5-hour window: reset since /);
        expect(lines[1]).toMatch(/^Used 41 % of the weekly window · resets /);
        expect([...c.querySelectorAll<HTMLElement>('.meter-fill')].map((m) => m.style.width)).toEqual(['0%', '41%']);
        expect(c.querySelector('.note')?.textContent).toMatch(/^As of the last Codex turn, .* · plan: plus\.$/);
    });

    it('UW-7 retention: 3 chats with the setting at 30; Export posts exportAtRisk; hidden when none is due and the setting is 365', () => {
        const posted: WebviewMessage[] = [];
        const c = renderRetention(document, { days: 30, fromSetting: true, soon: 2, past: 1 }, (m) => posted.push(m)) as HTMLElement;
        expect(c.textContent).toContain('Claude Code deletes chats not used for 30 days (cleanupPeriodDays, default 30; your setting: 30).');
        expect(c.querySelector('.retention-count')?.textContent).toBe('2 chats reach that age in the next 7 days; 1 is already past it.');
        const [exp, how] = [...c.querySelectorAll<HTMLButtonElement>('button')];
        expect(exp.textContent).toBe('Export these 3 to Markdown…');
        exp.click();
        how.click();
        expect(posted).toEqual([{ command: 'exportAtRisk' }, { command: 'openLink', url: RETENTION_DOCS_URL }]);
        expect(renderRetention(document, { days: 365, fromSetting: true, soon: 0, past: 0 }, () => undefined)).toBeUndefined();
        const zero = renderRetention(document, { days: 30, fromSetting: false, soon: 0, past: 0 }, () => undefined) as HTMLElement;
        expect(zero.querySelectorAll('button')).toHaveLength(1);
        expect(zero.textContent).toContain('not set, so the default applies');
    });
});
