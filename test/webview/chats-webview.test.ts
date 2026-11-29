// @vitest-environment jsdom
/** MD-D*, LS-*, RD-*, CH-*, ST-1…ST-5: the Chats panel page, rendered in jsdom with a recording VS Code API. */
import { beforeEach, describe, expect, it } from 'vitest';
import { parseMarkdown } from '../../src/render/md-blocks';
import type { Boot, ChatPage, SessionRow, StatsData, WebviewMessage } from '../../src/vscode/chats-protocol';
import { BAR_W, renderBars, renderPerDay, renderTokens } from '../../src/webview/charts';
import { applyFilter, createList, dayBucket, NO_FILTER } from '../../src/webview/list';
import { start, type VsApi } from '../../src/webview/main';
import { renderBlocks } from '../../src/webview/md-dom';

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
    tokens: { claude: { input: 100, output: 200, cacheRead: 300, cacheWrite: 50, total: 650, records: 3 }, codex: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0, total: 30, records: 1 } },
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

    it('CH-3 tokens: one stacked bar per assistant that records them; Copilot not recorded', () => {
        const t = stats().tokens as Exclude<StatsData['tokens'], 'counting'>;
        const f = renderTokens(document, { claude: t.claude, codex: null });
        expect(f.querySelectorAll('g.token-row')).toHaveLength(1);
        expect(f.querySelectorAll('g.token-row rect')).toHaveLength(4);
        expect(f.textContent).toContain('Copilot: not recorded');
    });

    it('CH-4 a bar in "Largest chats" opens that chat in the Chats tab', () => {
        const { app, api, root } = mount(boot({ tab: 'stats' }));
        app.handle({ type: 'stats', stats: stats() });
        (root.querySelector('.clickable') as SVGGElement).dispatchEvent(new Event('click', { bubbles: true }));
        expect(api.posted.at(-1)).toEqual({ command: 'open', id: 'claude:aaaa1111-x', fromTurn: 0 });
        expect(app.tab).toBe('chats');
    });
});

describe('stats tab', () => {
    it('ST-1 "Show as table" shows the same numbers as the chart', () => {
        const { app, root } = mount(boot({ tab: 'stats' }));
        app.handle({ type: 'stats', stats: stats() });
        const figs = [...root.querySelectorAll<HTMLElement>('figure.chart')];
        expect(figs).toHaveLength(5);
        const bars = figs[1];
        const table = bars.querySelector('table') as HTMLTableElement;
        expect(table.hidden).toBe(true);
        (bars.querySelector('.link-button') as HTMLButtonElement).click();
        expect(table.hidden).toBe(false);
        const cells = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
        expect(cells).toEqual([['Claude Code', '40'], ['Codex', '30'], ['Copilot', '13']]);
        const svgTitles = [...bars.querySelectorAll('rect > title')].map((t) => t.textContent);
        expect(svgTitles).toEqual(['Claude Code: 40', 'Codex: 30', 'Copilot: 13']);
    });

    it('ST-2 the days selector asks for that range', () => {
        const { api, root } = mount(boot({ tab: 'stats' }));
        expect(api.posted).toContainEqual({ command: 'stats', days: 30 });
        (root.querySelector('[data-days="90"]') as HTMLButtonElement).click();
        expect(api.posted.at(-1)).toEqual({ command: 'stats', days: 90 });
    });

    it('ST-3 a chat title with markup is shown as text', () => {
        const { app, root } = mount(boot({ tab: 'stats' }));
        app.handle({ type: 'stats', stats: stats() });
        const pane = root.querySelector('.pane-stats') as HTMLElement;
        expect(pane.querySelectorAll('b')).toHaveLength(0);
        expect([...pane.querySelectorAll('.bar-label')].some((t) => t.textContent === '<b>x</b>')).toBe(true);
    });

    it('ST-4 tokens show "counting…" first, then the chart', () => {
        const { app, root } = mount(boot({ tab: 'stats' }));
        app.handle({ type: 'stats', stats: stats({ tokens: 'counting' }) });
        expect(root.querySelector('.pane-stats')?.textContent).toContain('counting…');
        app.handle({ type: 'stats', stats: stats() });
        expect(root.querySelector('.pane-stats')?.textContent).not.toContain('counting…');
        expect(root.querySelectorAll('g.token-row')).toHaveLength(2);
    });

    it('ST-5 no chats: "No chats found." and a way to the Where tab', () => {
        const { app, api, root } = mount(boot({ tab: 'stats', sessions: [] }));
        app.handle({ type: 'stats', stats: stats({ perAssistant: { copilot: 0, claude: 0, codex: 0 }, largest: [] }) });
        const pane = root.querySelector('.pane-stats') as HTMLElement;
        expect(pane.textContent).toContain('No chats found.');
        (pane.querySelector('[data-tab="where"]') as HTMLButtonElement).click();
        expect(app.tab).toBe('where');
        expect(api.posted.at(-1)).toEqual({ command: 'where' });
    });
});
