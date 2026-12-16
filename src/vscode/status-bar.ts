/**
 * The status-bar item (LD-7, setting `axyomeLite.statusBar`): today's prompts and tokens, or the Codex limit.
 * A click opens the dashboard on Home. Refreshed by a quiet warm scan after a startup delay, then on an interval and
 * when the window gets focus; it never starts a scan while another one runs (it takes that scan's result), and with
 * `off` there is no item, no timer and no scan.
 */
import type * as vscodeTypes from 'vscode';
import { ASSISTANT_LABEL, ASSISTANTS } from '../model';
import { windowLabel } from '../usage/codex-limits';
import { liveCodexWindow, statusFigures, todayTotal, type StatusFigures } from '../usage/status-figures';
import type { FileSummary, UsageRef } from '../usage/summary';
import type { UsageScan } from '../usage/worker';
import { shortCount } from '../render/wrapped-svg';
import { progressText } from '../render/progress-text';
import type { ScanProgress } from '../usage/scan';

type Api = typeof vscodeTypes;
export type StatusMode = 'today' | 'codex' | 'off';
export const STATUS_MODES: readonly StatusMode[] = ['today', 'codex', 'off'];
export const OPEN_DASHBOARD = 'axyomeLite.openDashboard';
/** First refresh after start-up, so the window opens first. */
export const STARTUP_DELAY_MS = 15_000;
/** V-LD5: warm scans are cheap enough for 5 minutes; a full scan each time (cache off) gets 15. */
export const INTERVAL_MS = 5 * 60_000;
export const INTERVAL_NO_CACHE_MS = 15 * 60_000;
/** Focus refreshes no more often than this. */
export const FOCUS_MIN_GAP_MS = 60_000;
/** PB-4: a scan that reads files shows its progress in the item once it has run this long. */
export const PROGRESS_AFTER_MS = 2000;

/** The item's text during a scan (PB-4): "$(sync~spin) 312/1,231". */
export function formatProgressText(p: ScanProgress): string {
    return `$(sync~spin) ${Math.round(p.done).toLocaleString('en-US')}/${Math.round(p.total).toLocaleString('en-US')}`;
}

/** The figures and the Codex window moved to `usage/status-figures` (no `vscode` import); re-exported here. */
export { liveCodexWindow, statusFigures, type StatusFigures };

export function modeOf(v: unknown): StatusMode {
    return STATUS_MODES.includes(v as StatusMode) ? v as StatusMode : 'today';
}

/** "💬 42 · 1.2 M tok", or "Codex 37 % (5-hour)" in mode `codex` when a window is live. */
export function formatStatusText(mode: StatusMode, f: StatusFigures): string {
    if (mode === 'codex') {
        const w = liveCodexWindow(f.codexLimits, f.now);
        if (w) { return `Codex ${Math.round(w.usedPercent)} % (${windowLabel(w.minutes)})`; }
    }
    return `💬 ${todayTotal(f, 'prompts')} · ${shortCount(todayTotal(f, 'tokens'))} tok`;
}

/** How full the Codex limit shown in the item is: no colour, the warning colour or the error colour. */
export type LimitLevel = 'none' | 'warning' | 'error';
/** The percentages at which the item turns to the warning and the error colour (settings codexLimitWarning, codexLimitError). */
export interface LimitLevels { warningAt: number; errorAt: number }
export const DEFAULT_LIMIT_LEVELS: LimitLevels = { warningAt: 70, errorAt: 90 };
/** The only two background colours VS Code allows on a status bar item. */
export const LIMIT_COLOR: Record<Exclude<LimitLevel, 'none'>, string> = {
    warning: 'statusBarItem.warningBackground',
    error: 'statusBarItem.errorBackground',
};

const percent = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(1, v)) : fallback);

/** The two settings, each a number from 1 to 100 (anything else gives the default); the error level is never below the warning level. */
export function limitLevelsOf(warning: unknown, error: unknown): LimitLevels {
    const warningAt = percent(warning, DEFAULT_LIMIT_LEVELS.warningAt);
    return { warningAt, errorAt: Math.max(warningAt, percent(error, DEFAULT_LIMIT_LEVELS.errorAt)) };
}

/** The colour level of the item: only in mode `codex`, from the same live window the text shows. */
export function limitLevel(mode: StatusMode, f: StatusFigures, levels: LimitLevels): LimitLevel {
    if (mode !== 'codex') { return 'none'; }
    const w = liveCodexWindow(f.codexLimits, f.now);
    if (!w) { return 'none'; }
    if (w.usedPercent >= levels.errorAt) { return 'error'; }
    return w.usedPercent >= levels.warningAt ? 'warning' : 'none';
}

const credits = (c: number | null): string => (c === null ? '' : ` · ${Math.round(c * 100) / 100} credits`);

/** One line per assistant with activity today, the live Codex limit, and the click hint. */
export function formatStatusTooltip(f: StatusFigures): string {
    const lines = ['Axyome Lite, today'];
    for (const a of ASSISTANTS) {
        const x = f.todayBy[a];
        let line = `${ASSISTANT_LABEL[a]}: ${x.prompts} ${x.prompts === 1 ? 'prompt' : 'prompts'} · ${shortCount(x.tokens)} tokens`;
        if (a === 'copilot') { line += credits(x.credits); }
        if (a === 'codex') {
            const w = liveCodexWindow(f.codexLimits, f.now);
            if (w) { line += ` · limit ${Math.round(w.usedPercent)} % (${windowLabel(w.minutes)})`; }
        }
        lines.push(line);
    }
    lines.push('Click to open the dashboard');
    return lines.join('\n');
}

export interface StatusUsage {
    readonly scanning: boolean;
    summaries(refs: readonly UsageRef[], onProgress?: undefined, opts?: { quiet?: boolean }): Promise<UsageScan>;
    onDidScan(listener: (scan: UsageScan) => void): { dispose(): void };
    /** Every scan's progress, whoever started it (PB-4); optional for test doubles. */
    onDidProgress?(watcher: (p: ScanProgress) => void): { dispose(): void };
    /** When the running scan started. */
    readonly startedAt?: number;
}

export interface StatusBarDeps {
    api: Api;
    usage: StatusUsage;
    refs: () => Promise<UsageRef[]>;
    mode: () => StatusMode;
    cacheEnabled?: () => boolean;
    /** The colour levels of the Codex limit; absent: DEFAULT_LIMIT_LEVELS. */
    levels?: () => LimitLevels;
    now?: () => number;
    offsetMin?: number;
    log?: (line: string) => void;
}

export class StatusBarController {
    private item: vscodeTypes.StatusBarItem | undefined;
    private timer: ReturnType<typeof setInterval> | undefined;
    private startTimer: ReturnType<typeof setTimeout> | undefined;
    private lastRefresh = 0;
    private readonly subs: { dispose(): void }[] = [];
    private mode: StatusMode = 'off';
    /** The figures text and tooltip shown before a scan's progress replaced them. */
    private shown: { text: string; tooltip: string | vscodeTypes.MarkdownString | undefined } | undefined;

    constructor(private readonly deps: StatusBarDeps) {}

    /** Reads the setting and starts (or stops) accordingly. Call again when the setting changes. */
    start(): void {
        this.stop();
        this.mode = this.deps.mode();
        if (this.mode === 'off') { return; }
        const api = this.deps.api;
        const item = api.window.createStatusBarItem('axyomeLite.status', api.StatusBarAlignment.Right, 100);
        item.name = 'Axyome Lite';
        item.command = OPEN_DASHBOARD;
        item.text = '💬 …';
        item.tooltip = 'Axyome Lite: reading today\'s chats…';
        item.show();
        this.item = item;
        this.subs.push(this.deps.usage.onDidScan((scan) => { this.shown = undefined; this.show(scan.files); }));
        const watch = this.deps.usage.onDidProgress?.((p) => this.progress(p));
        if (watch) { this.subs.push(watch); }
        this.subs.push(api.window.onDidChangeWindowState((s) => {
            if (s.focused && this.now() - this.lastRefresh >= FOCUS_MIN_GAP_MS) { void this.refresh(); }
        }));
        this.startTimer = setTimeout(() => {
            this.startTimer = undefined;
            void this.refresh();
            const every = this.deps.cacheEnabled?.() === false ? INTERVAL_NO_CACHE_MS : INTERVAL_MS;
            this.timer = setInterval(() => { void this.refresh(); }, every);
        }, STARTUP_DELAY_MS);
    }

    get visible(): boolean { return this.item !== undefined; }
    get timers(): number { return (this.timer ? 1 : 0) + (this.startTimer ? 1 : 0); }

    private now(): number { return this.deps.now?.() ?? Date.now(); }

    /** One quiet scan, unless one is already running (its result arrives through onDidScan). */
    async refresh(): Promise<void> {
        if (!this.item || this.deps.usage.scanning) { return; }
        this.lastRefresh = this.now();
        try {
            await this.deps.usage.summaries(await this.deps.refs(), undefined, { quiet: true });
        } catch (e) {
            this.restore();
            this.deps.log?.(`status bar: ${(e as Error).message}`);
        }
    }

    /** PB-4: a scan that reads files and has run PROGRESS_AFTER_MS shows "$(sync~spin) n/m" until it ends. */
    private progress(p: ScanProgress): void {
        const item = this.item;
        if (!item) { return; }
        const started = this.deps.usage.startedAt;
        const elapsedMs = started === undefined ? 0 : this.now() - started;
        if (p.done >= p.total) { this.restore(); return; }
        if (p.fromCache >= p.total || elapsedMs < PROGRESS_AFTER_MS) { return; }
        if (!this.shown) { this.shown = { text: item.text, tooltip: item.tooltip }; }
        item.text = formatProgressText(p);
        item.tooltip = `Axyome Lite: ${progressText({ ...p, elapsedMs, noun: 'chat files' })}`;
    }

    /** Puts back the figures a scan's progress replaced (a scan that failed sends no result). */
    private restore(): void {
        if (this.item && this.shown) { this.item.text = this.shown.text; this.item.tooltip = this.shown.tooltip; }
        this.shown = undefined;
    }

    private show(files: readonly FileSummary[]): void {
        if (!this.item) { return; }
        const f = statusFigures(files, this.now(), this.deps.offsetMin);
        this.item.text = formatStatusText(this.mode, f);
        this.item.tooltip = formatStatusTooltip(f);
        const level = limitLevel(this.mode, f, this.deps.levels?.() ?? DEFAULT_LIMIT_LEVELS);
        this.item.backgroundColor = level === 'none' ? undefined : new this.deps.api.ThemeColor(LIMIT_COLOR[level]);
    }

    stop(): void {
        if (this.startTimer) { clearTimeout(this.startTimer); this.startTimer = undefined; }
        if (this.timer) { clearInterval(this.timer); this.timer = undefined; }
        for (const s of this.subs.splice(0)) { s.dispose(); }
        this.item?.dispose();
        this.item = undefined;
    }

    dispose(): void { this.stop(); }
}
