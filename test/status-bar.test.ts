/** SB-1…SB-6, EX-L1: the status-bar item (LD-7) with fake timers and the recording vscode mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { activate } from '../src/extension';
import type { FileSummary, HourRow } from '../src/usage/summary';
import type { UsageScan } from '../src/usage/worker';
import {
    FOCUS_MIN_GAP_MS, formatProgressText, formatStatusText, formatStatusTooltip, INTERVAL_MS, INTERVAL_NO_CACHE_MS, OPEN_DASHBOARD, PROGRESS_AFTER_MS, STARTUP_DELAY_MS,
    StatusBarController, statusFigures, type StatusFigures, type StatusMode,
} from '../src/vscode/status-bar';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { tmpDir } from './helpers';

type Api = typeof vscodeTypes;
const asApi = (m: unknown): Api => m as Api;
const NOW = Date.parse('2026-11-20T12:00:00.000Z');

const figures = (over: Partial<StatusFigures> = {}): StatusFigures => ({
    todayBy: {
        copilot: { prompts: 20, tokens: 200_000, credits: 3.5 },
        claude: { prompts: 12, tokens: 900_000, credits: null },
        codex: { prompts: 10, tokens: 100_000, credits: null },
    },
    now: NOW,
    ...over,
});
const fiveHour = { at: '2026-11-20T11:00:00.000Z', windows: [{ minutes: 300, usedPercent: 37.2, resetsAt: '2026-11-20T14:00:00.000Z' }, { minutes: 10_080, usedPercent: 12, resetsAt: '2026-11-25T00:00:00.000Z' }] };

/** A recording usage service: every scan is logged with its options and announced to the listeners. */
function fakeUsage(files: FileSummary[] = []) {
    const listeners: ((s: UsageScan) => void)[] = [];
    const u = {
        scanning: false,
        scans: [] as ({ quiet?: boolean } | undefined)[],
        files,
        async summaries(_refs: unknown, _p?: undefined, opts?: { quiet?: boolean }): Promise<UsageScan> {
            u.scans.push(opts);
            const scan: UsageScan = { files: u.files, read: 0, fromCache: u.files.length, savedAt: 0, aborted: false };
            for (const l of listeners) { l(scan); }
            return scan;
        },
        onDidScan(l: (s: UsageScan) => void) { listeners.push(l); return { dispose: () => { listeners.splice(listeners.indexOf(l), 1); } }; },
        announce(scan: UsageScan) { for (const l of listeners) { l(scan); } },
    };
    return u;
}

const row = (hour: string, over: Partial<HourRow>): HourRow => ({ hour, model: '', prompts: 0, requests: 0, toolCalls: 0, toolErrors: null, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, credits: null, creditRequests: 0, ...over });
const summaryOf = (assistant: FileSummary['assistant'], hours: HourRow[]): FileSummary => ({ v: 2, assistant, id: `${assistant}:s`, file: `/x/${assistant}`, size: 1, mtimeMs: 0, headHash: '', headLen: 0, offset: 0, hours, tools: {}, edits: {} });

function controller(mode: StatusMode, usage = fakeUsage(), cacheEnabled = true) {
    const m = createVscodeMock();
    const c = new StatusBarController({ api: asApi(m), usage, refs: async () => [], mode: () => mode, cacheEnabled: () => cacheEnabled, now: () => Date.now(), offsetMin: 0 });
    return { m, c, usage };
}

describe('formatStatusText', () => {
    it('SB-1 mode today: "💬 42 · 1.2 M tok" over the three assistants', () => {
        expect(formatStatusText('today', figures())).toBe('💬 42 · 1.2 M tok');
        expect(formatStatusText('today', figures({ codexLimits: fiveHour }))).toBe('💬 42 · 1.2 M tok');
    });

    it('SB-2 mode codex: the live 5-hour window; with no Codex data or a reset window, the today text', () => {
        expect(formatStatusText('codex', figures({ codexLimits: fiveHour }))).toBe('Codex 37 % (5-hour)');
        expect(formatStatusText('codex', figures())).toBe('💬 42 · 1.2 M tok');
        expect(formatStatusText('codex', figures({ codexLimits: fiveHour, now: Date.parse('2026-11-26T00:00:00Z') }))).toBe('💬 42 · 1.2 M tok');
    });
});

describe('formatStatusTooltip', () => {
    it('SB-5 one line per assistant, credits on Copilot, the Codex limit, and the click hint', () => {
        expect(formatStatusTooltip(figures({ codexLimits: fiveHour })).split('\n')).toEqual([
            'Axyome Lite, today',
            'Copilot: 20 prompts · 200.0 K tokens · 3.5 credits',
            'Claude Code: 12 prompts · 900.0 K tokens',
            'Codex: 10 prompts · 100.0 K tokens · limit 37 % (5-hour)',
            'Click to open the dashboard',
        ]);
    });
});

describe('StatusBarController', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
    afterEach(() => { vi.useRealTimers(); });

    it('SB-3 setting off: no item, no timer, no scan', async () => {
        const { m, c, usage } = controller('off');
        c.start();
        expect(c.visible).toBe(false);
        expect(c.timers).toBe(0);
        expect(m.calls.some((x) => x.name === 'window.createStatusBarItem')).toBe(false);
        await vi.advanceTimersByTimeAsync(3600_000);
        m.fireWindowState(true);
        expect(usage.scans).toEqual([]);
    });

    it('SB-4 first refresh after the startup delay, one per interval, none during another scan, focus at most once a minute', async () => {
        const { m, c, usage } = controller('today', fakeUsage([summaryOf('claude', [row('2026-11-20T10', { prompts: 4, requests: 2, input: 1000, output: 500 })])]));
        c.start();
        expect(c.timers).toBe(1);
        await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS - 1);
        expect(usage.scans).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(usage.scans).toEqual([{ quiet: true }]);
        expect(m.statusItems[0].text).toBe('💬 4 · 1.5 K tok');
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(usage.scans).toHaveLength(2);
        usage.scanning = true;
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        m.fireWindowState(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(usage.scans).toHaveLength(2);
        usage.scanning = false;
        m.fireWindowState(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(usage.scans).toHaveLength(3);
        await vi.advanceTimersByTimeAsync(FOCUS_MIN_GAP_MS - 1000);
        m.fireWindowState(true);
        await vi.advanceTimersByTimeAsync(0);
        expect(usage.scans).toHaveLength(3);
        // A dashboard scan's result updates the item without a scan of its own.
        usage.announce({ files: [summaryOf('codex', [row('2026-11-20T11', { prompts: 2 })])], read: 0, fromCache: 1, savedAt: 0, aborted: false });
        expect(m.statusItems[0].text).toBe('💬 2 · 0 tok');
        c.stop();
        expect(c.timers).toBe(0);
        expect(m.statusItems[0].disposed).toBe(true);
        await vi.advanceTimersByTimeAsync(3600_000);
        expect(usage.scans).toHaveLength(3);
    });

    it('SB-4b with the cache off the interval is 15 minutes', async () => {
        const { c, usage } = controller('today', fakeUsage(), false);
        c.start();
        await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
        expect(usage.scans).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_MS);
        expect(usage.scans).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(INTERVAL_NO_CACHE_MS - INTERVAL_MS);
        expect(usage.scans).toHaveLength(2);
        c.dispose();
    });

    it('SB-6 the item opens the dashboard and is named', () => {
        const { m, c } = controller('codex');
        c.start();
        expect(m.statusItems).toHaveLength(1);
        expect(m.statusItems[0]).toMatchObject({ command: OPEN_DASHBOARD, name: 'Axyome Lite', shown: true, id: 'axyomeLite.status', alignment: 2 });
        c.dispose();
    });

    it('statusFigures takes today per assistant from the summaries', () => {
        const f = statusFigures([summaryOf('copilot', [row('2026-11-20T09', { prompts: 3, input: 100, credits: 1.25, creditRequests: 1 }), row('2026-11-19T09', { prompts: 9 })])], NOW, 0);
        expect(f.todayBy.copilot).toEqual({ prompts: 3, tokens: 100, credits: 1.25 });
        expect(f.todayBy.claude).toEqual({ prompts: 0, tokens: 0, credits: null });
    });
});

describe('activate', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('EX-L1 registers axyomeLite.openDashboard and creates the item unless the setting is off', () => {
        vi.useFakeTimers();
        const ctxOf = () => ({ subscriptions: [] as { dispose(): void }[], globalState: createMemento(), globalStorageUri: { fsPath: tmpDir() } });
        const m = createVscodeMock();
        const c = ctxOf();
        activate(c as unknown as vscodeTypes.ExtensionContext, asApi(m));
        expect(m.commandsRegistered.has(OPEN_DASHBOARD)).toBe(true);
        expect(m.statusItems).toHaveLength(1);
        expect(m.statusItems[0]).toMatchObject({ command: OPEN_DASHBOARD, shown: true });
        // A change of the setting restarts the item.
        m.fireConfigChange('axyomeLite.statusBar');
        expect(m.statusItems).toHaveLength(2);
        expect(m.statusItems[0].disposed).toBe(true);
        for (const s of c.subscriptions) { s.dispose(); }

        const off = createVscodeMock({ config: { 'axyomeLite.statusBar': 'off' } });
        const c2 = ctxOf();
        activate(c2 as unknown as vscodeTypes.ExtensionContext, asApi(off));
        expect(off.commandsRegistered.has(OPEN_DASHBOARD)).toBe(true);
        expect(off.statusItems).toHaveLength(0);
        for (const s of c2.subscriptions) { s.dispose(); }
    });
});

describe('StatusBarController progress (PB-4)', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
    afterEach(() => { vi.useRealTimers(); });

    it('PB-T7 a scan that reads files shows "$(sync~spin) n/m" after 2 s, then the figures again', async () => {
        const usage = Object.assign(fakeUsage([summaryOf('claude', [row('2026-11-20T10', { prompts: 4, requests: 2, input: 1000, output: 500 })])]), {
            watchers: [] as ((p: { done: number; total: number; fromCache: number }) => void)[],
            startedAt: undefined as number | undefined,
            onDidProgress(w: (p: { done: number; total: number; fromCache: number }) => void) { usage.watchers.push(w); return { dispose: () => { usage.watchers.splice(usage.watchers.indexOf(w), 1); } }; },
            tick(p: { done: number; total: number; fromCache: number }) { for (const w of usage.watchers) { w(p); } },
        });
        const { m, c } = controller('today', usage);
        c.start();
        await vi.advanceTimersByTimeAsync(STARTUP_DELAY_MS);
        const item = m.statusItems[0];
        expect(item.text).toBe('💬 4 · 1.5 K tok');
        // a scan that reads files: nothing before PROGRESS_AFTER_MS
        usage.startedAt = Date.now();
        usage.tick({ done: 10, total: 1231, fromCache: 0 });
        expect(item.text).toBe('💬 4 · 1.5 K tok');
        await vi.advanceTimersByTimeAsync(PROGRESS_AFTER_MS);
        usage.tick({ done: 312, total: 1231, fromCache: 0 });
        expect(item.text).toBe('$(sync~spin) 312/1,231');
        expect(formatProgressText({ done: 312, total: 1231, fromCache: 0 })).toBe('$(sync~spin) 312/1,231');
        expect(item.tooltip).toBe('Axyome Lite: Reading 312 of 1,231 chat files · 25 %');
        // the scan ends: the figures come back (the last progress, then the result)
        usage.tick({ done: 1231, total: 1231, fromCache: 0 });
        expect(item.text).toBe('💬 4 · 1.5 K tok');
        usage.announce({ files: usage.files, read: 1231, fromCache: 0, savedAt: 0, aborted: false });
        expect(item.text).toBe('💬 4 · 1.5 K tok');
        // a warm scan (all from cache) never shows progress
        usage.startedAt = Date.now() - 10_000;
        usage.tick({ done: 5, total: 10, fromCache: 10 });
        expect(item.text).toBe('💬 4 · 1.5 K tok');
        c.stop();
        expect(usage.watchers).toHaveLength(0);
    });
});
