/**
 * The status-bar item (LD-7, setting `axyomeLite.statusBar`): today's prompts and tokens, or the Codex limit.
 * A click opens the dashboard on Home. Refreshed by a quiet warm scan after a startup delay, then on an interval and
 * when the window gets focus; it never starts a scan while another one runs (it takes that scan's result), and with
 * `off` there is no item, no timer and no scan.
 */
import type * as vscodeTypes from 'vscode';
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import { aggregateUsage, type DayFigures } from '../usage/aggregate';
import type { CodexLimits } from '../usage/codex-limits';
import { windowLabel } from '../usage/codex-limits';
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

export interface StatusFigures {
    todayBy: Record<Assistant, DayFigures>;
    codexLimits?: CodexLimits;
    now: number;
}

export function modeOf(v: unknown): StatusMode {
    return STATUS_MODES.includes(v as StatusMode) ? v as StatusMode : 'today';
}

/** The figures the item shows, from the scan's summaries. */
export function statusFigures(files: readonly FileSummary[], now: number, offsetMin?: number): StatusFigures {
    const d = aggregateUsage(files, { period: 'today', now, offsetMin });
    return { todayBy: d.home.todayBy, ...(d.codexLimits ? { codexLimits: d.codexLimits } : {}), now };
}

const sum = (f: StatusFigures, k: 'prompts' | 'tokens'): number => ASSISTANTS.reduce((n, a) => n + f.todayBy[a][k], 0);

/** The highest Codex window that has not reset yet. */
export function liveCodexWindow(l: CodexLimits | undefined, now: number): { minutes: number; usedPercent: number; resetsAt: string } | undefined {
    if (!l) { return undefined; }
    const live = l.windows.filter((w) => Date.parse(w.resetsAt) > now);
    return live.sort((a, b) => b.usedPercent - a.usedPercent)[0];
}

/** "💬 42 · 1.2 M tok", or "Codex 37 % (5-hour)" in mode `codex` when a window is live. */
export function formatStatusText(mode: StatusMode, f: StatusFigures): string {
    if (mode === 'codex') {
        const w = liveCodexWindow(f.codexLimits, f.now);
        if (w) { return `Codex ${Math.round(w.usedPercent)} % (${windowLabel(w.minutes)})`; }
    }
    return `💬 ${sum(f, 'prompts')} · ${shortCount(sum(f, 'tokens'))} tok`;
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
