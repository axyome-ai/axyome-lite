/**
 * The dashboard "Axyome Lite" (LD-1): Home, a filterable list of every chat with a reader that shows each
 * message's Markdown formatted, Activity, AI, Projects, Limits and the "Where are my chats?" report. It lives in a
 * webview view in Lite's own activity-bar container (SV-3; DashboardViewProvider), not in an editor tab.
 *
 * The page runs one script, inlined with a nonce; it loads nothing and has no network access. Chat text reaches it
 * as data and is rendered with textContent only. The page names chats by id; this side checks each id against its own
 * list and never takes a path from the page (a file touched by AI is asked for by its index in the host's last list).
 * Writes happen only through a save dialog: "Export", "Share my month" (the card) and "Export report".
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import type * as vscodeTypes from 'vscode';
import { LiteError, type Conversation, type SessionRef } from '../model';
import type { Peek } from '../read';
import { storeRoots, whereReportMarkdown, type Discovery } from '../locate';
import { exportTargetProblem } from '../locate/safe-path';
import { cardFigures, cardLeaks, periodCardText } from '../render/period-card';
import { renderPeriodReport } from '../report/period-report';
import { workspaceRelative } from '../usage/files-touched';
import { readConversation } from '../read';
import { codeBlockText } from '../render/md-blocks';
import { pageTurns } from '../render/pages';
import { redactForExport } from '../render/redact';
import { collectChatStats } from '../stats/collect';
import { aggregateUsage, type Period, type UsageData } from '../usage/aggregate';
import { chatsAtRisk, readCleanupPeriod, type CleanupPeriod } from '../usage/retention';
import { usageRefs, type ScanProgress } from '../usage/scan';
import type { FileSummary, UsageRef } from '../usage/summary';
import type { UsageScan } from '../usage/worker';
import { copyChat, exportChat, exportMany, openPreview, openSource, readSettings, type ActionDeps } from './actions';
import { toWebviewMessage, type Boot, type ChatTurn, type HostMessage, type SessionRow, type StatsData, type Tab, type UsageView } from './chats-protocol';
import { safeFileName } from './actions';
import { xmHandoff } from './xm-handoff';

declare const __CHATS_WEBVIEW_JS__: string | undefined;
declare const __CHATS_WEBVIEW_CSS__: string | undefined;
/** The bundled page script and style (scripts/build.mjs); empty when running from source (tests). */
export const WEBVIEW_JS = typeof __CHATS_WEBVIEW_JS__ === 'string' ? __CHATS_WEBVIEW_JS__ : '';
export const WEBVIEW_CSS = typeof __CHATS_WEBVIEW_CSS__ === 'string' ? __CHATS_WEBVIEW_CSS__ : '';

export const TITLE_BATCH = 50;

export interface PanelDeps {
    actions: ActionDeps;
    refresh(): Promise<Discovery>;
    /** The title the Chats view shows (its cached head peek). */
    titleOf(ref: SessionRef): string | undefined;
    /** Title and, for Claude Code, the cwd folder name, as the Chats view shows them (#369). */
    labelOf(ref: SessionRef): Peek;
    read?: (ref: SessionRef) => Promise<Conversation>;
    /** The usage scan (UsageService); one per extension, shared by panels. */
    usage?: UsageSource;
    /** `cleanupPeriodDays` from ~/.claude/settings.json (read only). */
    cleanup?: () => CleanupPeriod;
    /** Size of the usage cache file, for the "cache 3.1 MB" line. */
    cacheBytes?: () => number | null;
    now?: () => number;
    /** Lite's own version, shown in the page's footer (VR-1). */
    version?: string;
    /** Whether Axyome XM is installed: its links then say "Open Axyome XM" (F-3). */
    xmInstalled?: () => boolean;
}

/** UX-3: the first-run welcome is shown on the first page built, then never again (one boolean in globalState). */
export const WELCOME_KEY = 'axyomeLite.welcomeShown';
/** VR-2 (#382): a page asking for figures from a scan older than this gets a new (warm) scan. */
export const RESCAN_AFTER_MS = 60_000;

export interface UsageSource {
    summaries(refs: readonly UsageRef[], onProgress?: (p: ScanProgress, partial: FileSummary[]) => void): Promise<UsageScan>;
    rebuild(): void;
    abort(): void;
    /** When the running scan started; optional so test doubles may leave it out. */
    readonly startedAt?: number;
    /** Every completed scan, whoever started it (the status bar's every few minutes): an open page follows them. */
    onDidScan?(listener: (scan: UsageScan) => void): { dispose(): void };
}

/** How often a first scan posts partial figures to the page. */
export const PARTIAL_EVERY_MS = 750;

export type HandleResult = 'done' | 'ignored' | 'refused';

/** JSON that is safe inside a <script> element: no `<`, and no line separators. */
export function jsonForScript(v: unknown): string {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function renderChatsShell(boot: Boot, nonce: string, js: string = WEBVIEW_JS, css: string = WEBVIEW_CSS): string {
    const csp = `default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';`;
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
        + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Axyome Lite</title>'
        + `<style nonce="${nonce}">${css}</style></head><body><div id="app"></div>`
        + `<script type="application/json" id="boot">${jsonForScript(boot)}</script>`
        + `<script nonce="${nonce}">${js}</script></body></html>`;
}

/** A title as shown: redacted like the chat's text, unless the setting turns it off. */
const shownTitle = (title: string | undefined, redact: boolean): string | undefined => (title && redact ? redactForExport(title) : title);

/** The list rows. A Claude Code project is sent later by fillTitles (the store's folder name is a slug, #369). */
export function sessionRows(sessions: readonly SessionRef[], redact = true): SessionRow[] {
    return [...sessions]
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .map((s) => ({ id: s.id, assistant: s.assistant, project: s.assistant === 'claude' ? undefined : s.project, title: shownTitle(s.title, redact), mtimeMs: s.mtimeMs, size: s.size }));
}

/**
 * Posts the titles of untitled sessions and the folder names of Claude Code sessions (#369), newest first,
 * `TITLE_BATCH` per message; stops when `signal` aborts.
 */
export async function fillTitles(
    sessions: readonly SessionRef[],
    post: (m: HostMessage) => void,
    signal: { readonly aborted: boolean },
    labelOf: (ref: SessionRef) => Peek,
    redact = true,
): Promise<void> {
    const todo = [...sessions].filter((s) => !s.title || s.assistant === 'claude').sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = 0; i < todo.length; i += TITLE_BATCH) {
        if (signal.aborted) { return; }
        const titles: Record<string, string> = {};
        const projects: Record<string, string> = {};
        for (const s of todo.slice(i, i + TITLE_BATCH)) {
            const l = labelOf(s);
            if (l.title) { titles[s.id] = shownTitle(l.title, redact) ?? ''; }
            if (l.project) { projects[s.id] = l.project; }
        }
        if (signal.aborted) { return; }
        post({ type: 'titles', titles, projects, done: Math.min(i + TITLE_BATCH, todo.length), total: todo.length });
        await new Promise<void>((r) => setImmediate(r));
    }
}

const ALLOWED_LINK = new Set(['http:', 'https:', 'mailto:']);

/** The dashboard's view in Lite's activity-bar container (SV-2). */
export const DASHBOARD_VIEW = 'axyomeLite.dashboard';

/** What hosts the page: the sidebar view (a WebviewView). Only the parts used here. */
export interface ChatsHost {
    readonly webview: Pick<vscodeTypes.Webview, 'html' | 'postMessage' | 'onDidReceiveMessage'>;
    readonly visible: boolean;
    onDidDispose(listener: () => void): { dispose(): unknown };
}

interface ShowRequest { tab: Tab; openId?: string }

export class ChatsPanel {
    static current: ChatsPanel | undefined;
    /** A show asked for before the view was resolved: the first resolve builds the page on it. */
    static pending: ShowRequest | undefined;
    private disposed = false;
    /** A show asked for while the view was hidden: delivered when the reloaded page posts `ready` (SV-3, SV-7). */
    private pendingShow: ShowRequest | undefined;
    /** The list the page was built with; a reloaded page gets the current one if it changed since. */
    private bootDiscovery: Discovery;
    private generation = 0;
    private cache: { key: string; conv: Conversation; turns: ChatTurn[] } | undefined;
    private usageScan: UsageScan | undefined;
    private usageProjects = new Set<string>();
    /** The last full view's data (report, card text) and the absolute paths behind its files touched (openFile). */
    private lastData: UsageData | undefined;
    private lastTopFilePaths: string[] = [];

    /** The page's last figures request, so a scan started elsewhere is posted with the same filters (#382). */
    private lastUsageAsk: { period: Period; assistants?: UsageView['assistants']; project?: string } | undefined;
    /** True while this page's own scan runs: its result is posted by the request itself. */
    private ownScan = false;
    /** When this page last received figures (its clock), for RESCAN_AFTER_MS. */
    private usageAt = 0;

    constructor(private readonly host: ChatsHost, private readonly deps: PanelDeps, private discovery: Discovery) {
        this.bootDiscovery = discovery;
        const follow = deps.usage?.onDidScan?.((scan) => this.scanDone(scan));
        host.onDidDispose(() => {
            this.disposed = true;
            follow?.dispose();
            this.deps.usage?.abort();
            if (ChatsPanel.current === this) { ChatsPanel.current = undefined; }
        });
    }

    /** A scan someone else started (the status bar's): the page shows its figures with its own filters. */
    private scanDone(scan: UsageScan): void {
        if (this.disposed || this.ownScan || scan.aborted) { return; }
        this.usageScan = scan;
        this.usageAt = this.deps.now?.() ?? Date.now();
        const ask = this.lastUsageAsk;
        if (ask) { this.post({ type: 'usage', usage: this.usageView(scan.files, ask.period, ask.assistants, scan, ask.project, true), partial: false }); }
    }

    /**
     * A fresh listing from a usage scan (#382), every few minutes: new rows, sizes and dates; titles are read only for
     * chats the page has not seen, and the figures come with the scan itself.
     */
    listingChanged(d: Discovery): void {
        const known = new Set(this.discovery.sessions.map((x) => x.id));
        this.discovery = d;
        this.post({ type: 'sessions', sessions: sessionRows(d.sessions, this.redact()) });
        const fresh = d.sessions.filter((x) => !known.has(x.id));
        if (fresh.length) { void fillTitles(fresh, (x) => this.post(x), this.signal(), (r) => this.deps.labelOf(r), this.redact()); }
    }

    /** Builds the page in a resolved view (DashboardViewProvider), on the show asked for before, else on Home. */
    static attach(host: ChatsHost, deps: PanelDeps, d: Discovery): ChatsPanel {
        const asked = ChatsPanel.pending;
        ChatsPanel.pending = undefined;
        const p = new ChatsPanel(host, deps, d);
        ChatsPanel.current = p;
        // A page reloaded by VS Code restores its own saved tab; an explicit ask for a tab wins over it on `ready`.
        // (An asked chat is in the boot data, and the page opens it itself.)
        if (asked && !asked.openId) { p.pendingShow = asked; }
        const s = readSettings(deps.actions.api);
        host.webview.onDidReceiveMessage((m: unknown) => { void p.handle(m); });
        // UX-3: the welcome shows on the first page ever built; the flag is set now, so it is shown once.
        const state = deps.actions.globalState;
        const welcome = state.get<boolean>(WELCOME_KEY) !== true;
        if (welcome) { void state.update(WELCOME_KEY, true); }
        host.webview.html = renderChatsShell(
            {
                tab: asked?.tab ?? 'home', sessions: sessionRows(d.sessions, s.redact), days: s.days, redact: s.redact, openId: asked?.openId,
                ...(deps.version ? { version: deps.version } : {}),
                xmInstalled: deps.xmInstalled?.() === true,
                welcome,
            },
            randomBytes(16).toString('base64'),
        );
        return p;
    }

    /**
     * Shows the dashboard in the sidebar on `tab` (and the chat `openId`). A visible view gets `show` at once. A hidden
     * one reloads its page when shown, so the show waits for that page's `ready`. A view never resolved is built on it.
     */
    static async show(deps: PanelDeps, tab: Tab = 'home', openId?: string): Promise<ChatsPanel | undefined> {
        const { api } = deps.actions;
        const cur = ChatsPanel.current;
        if (cur && !cur.disposed) {
            const visible = cur.host.visible;
            if (!visible) { cur.pendingShow = { tab, openId }; }
            await api.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
            if (visible) { cur.post({ type: 'show', tab, openId }); }
            return cur;
        }
        ChatsPanel.pending = { tab, openId };
        await api.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
        return ChatsPanel.current;
    }

    get isDisposed(): boolean { return this.disposed; }

    post(m: HostMessage): void {
        if (!this.disposed) { void this.host.webview.postMessage(m); }
    }

    /** A new list of chats (the Refresh command or the page's ↻): the page gets it, and titles and figures restart. */
    sessionsChanged(d: Discovery): void {
        this.discovery = d;
        this.cache = undefined;
        this.usageScan = undefined;
        this.generation++;
        this.post({ type: 'sessions', sessions: sessionRows(d.sessions, this.redact()) });
        void fillTitles(d.sessions, (x) => this.post(x), this.signal(), (r) => this.deps.labelOf(r), this.redact());
    }

    private signal(): { readonly aborted: boolean } {
        const gen = this.generation;
        const self = this;
        return { get aborted(): boolean { return self.disposed || self.generation !== gen; } };
    }

    private find(id: string): SessionRef | undefined {
        return this.discovery.sessions.find((s) => s.id === id);
    }

    /** The setting that redacts exports also covers what this view shows. */
    private redact(): boolean { return readSettings(this.deps.actions.api).redact; }

    private async conversation(ref: SessionRef): Promise<{ conv: Conversation; turns: ChatTurn[] }> {
        const redact = this.redact();
        const key = `${ref.id}|${redact}`;
        if (this.cache?.key === key) { return this.cache; }
        const conv = await (this.deps.read ?? readConversation)(ref);
        const turns = conv.turns.map((t) => ({ role: t.role, text: redact ? redactForExport(t.text) : t.text, at: t.at, tools: t.tools }));
        this.cache = { key, conv, turns };
        return this.cache;
    }

    private async statsData(days: number): Promise<StatsData> {
        const d = this.discovery;
        const st = collectChatStats(d.sessions, { days, now: this.deps.now?.() });
        const byId = new Map(d.sessions.map((s) => [s.id, s]));
        return {
            days: st.days,
            perAssistant: st.perAssistant,
            storage: st.storage,
            perDayByAssistant: st.perDayByAssistant,
            largest: st.largest.map((l) => {
                const ref = byId.get(l.id);
                return { id: l.id, assistant: l.assistant, size: l.size, title: shownTitle(l.title ?? (ref ? this.deps.titleOf(ref) : undefined), this.redact()) };
            }),
        };
    }

    private workspaceFolders(): string[] {
        return (this.deps.actions.api.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    }

    private usageView(files: readonly FileSummary[], period: Period, assistants: UsageView['assistants'] | undefined, scan: Pick<UsageScan, 'savedAt' | 'cacheNote'>, project?: string, keep = false): UsageView {
        const now = this.deps.now?.() ?? Date.now();
        const byId = new Map(this.discovery.sessions.map((x) => [x.id, x]));
        const data = aggregateUsage(files, {
            period, now, assistants, project,
            titleOf: (id) => { const ref = byId.get(id); return ref ? shownTitle(ref.title ?? this.deps.titleOf(ref), this.redact()) : undefined; },
            workspaceFolders: this.workspaceFolders(),
            home: os.homedir(),
        });
        const { topFilePaths, ...shown } = data;
        if (keep) { this.lastData = data; this.lastTopFilePaths = topFilePaths; }
        const projectNames = [...new Set(files.filter((f) => !f.skipped).map((f) => f.project ?? '(no project)'))].sort((a, b) => a.localeCompare(b));
        const view: UsageView = { ...shown, projectNames, updatedAt: scan.savedAt, cacheBytes: this.deps.cacheBytes?.() ?? null, ...(scan.cacheNote ? { cacheNote: scan.cacheNote } : {}) };
        if (data.assistants.includes('claude') && this.deps.cleanup) {
            const c = this.deps.cleanup();
            const risk = chatsAtRisk(this.discovery.sessions, c.days, now);
            view.retention = { days: c.days, fromSetting: c.fromSetting, ...(c.problem ? { problem: c.problem } : {}), soon: risk.soon.length, past: risk.past.length };
        }
        this.usageProjects = new Set(data.projects.map((p) => p.project));
        return view;
    }

    /** Words a card must never hold (LD-8, PC-2): the home folder, the user name, project names, titles, model names. */
    private cardForbidden(): string[] {
        const out = new Set<string>([os.homedir()]);
        try { out.add(os.userInfo().username); } catch { /* no user name on this system */ }
        for (const f of this.usageScan?.files ?? []) {
            if (f.project) { out.add(f.project); }
            for (const r of f.hours) { if (r.model) { out.add(r.model); } }
        }
        for (const s of this.discovery.sessions) { if (s.title) { out.add(s.title); } if (s.project) { out.add(s.project); } }
        return [...out];
    }

    /** "Share my month": the page's SVG, checked; then the one file the user picks (PNG or SVG). */
    private async saveCard(svg: string, png: string): Promise<HandleResult> {
        const { api } = this.deps.actions;
        const leaks = cardLeaks(svg, this.cardForbidden());
        if (leaks.length) { void api.window.showErrorMessage('Axyome Lite: the card holds a name or path, so it was not saved.'); return 'refused'; }
        const folder = api.workspace.workspaceFolders?.[0]?.uri;
        const name = `axyome-lite-${this.lastData?.period ?? 'card'}.png`;
        const target = await api.window.showSaveDialog({
            defaultUri: folder ? api.Uri.joinPath(folder, name) : undefined,
            filters: { 'PNG image': ['png'], 'SVG image': ['svg'] },
            saveLabel: 'Save card',
        });
        if (!target) { return 'ignored'; }
        const problem = exportTargetProblem(target.fsPath, storeRoots(this.discovery), true);
        if (problem) { void api.window.showErrorMessage(`Axyome Lite: ${problem}`); return 'refused'; }
        const pngBytes = Buffer.from(png.slice('data:image/png;base64,'.length), 'base64');
        if (/\.svg$/i.test(target.fsPath)) { fs.writeFileSync(target.fsPath, svg, 'utf8'); } else {
            if (pngBytes.length === 0) { void api.window.showErrorMessage('Axyome Lite: the PNG could not be made here. Save the card as .svg instead.'); return 'refused'; }
            fs.writeFileSync(target.fsPath, pngBytes);
        }
        this.post({ type: 'saved', what: 'card', files: 1 });
        void api.window.showInformationMessage(`Axyome Lite: card saved to ${target.fsPath.split(/[\\/]/).pop()}`);
        return 'done';
    }

    private async exportReport(includeProjects: boolean): Promise<HandleResult> {
        const { api } = this.deps.actions;
        const d = this.lastData;
        if (!d) { return 'ignored'; }
        const folder = api.workspace.workspaceFolders?.[0]?.uri;
        const target = await api.window.showSaveDialog({
            defaultUri: folder ? api.Uri.joinPath(folder, safeFileName(`AI usage ${d.label}`)) : undefined,
            filters: { Markdown: ['md'] },
            saveLabel: 'Export report',
        });
        if (!target) { return 'ignored'; }
        const problem = exportTargetProblem(target.fsPath, storeRoots(this.discovery), true);
        if (problem) { void api.window.showErrorMessage(`Axyome Lite: ${problem}`); return 'refused'; }
        const now = this.deps.now?.() ?? Date.now();
        fs.writeFileSync(target.fsPath, renderPeriodReport(d, { includeProjects, generatedAt: new Date(now).toISOString() }), 'utf8');
        this.post({ type: 'saved', what: 'report', files: 1 });
        void api.window.showInformationMessage(`Axyome Lite: report saved to ${target.fsPath.split(/[\\/]/).pop()}`);
        return 'done';
    }

    /** A file touched by AI, by index: opened only when it exists inside an open workspace folder. */
    private async openFile(index: number): Promise<HandleResult> {
        const { api } = this.deps.actions;
        const file = this.lastTopFilePaths[index];
        if (!file || workspaceRelative(file, this.workspaceFolders()) === undefined || !fs.existsSync(file)) { return 'ignored'; }
        const doc = await api.workspace.openTextDocument(api.Uri.file(file));
        await api.window.showTextDocument(doc, { preview: true });
        return 'done';
    }

    /** Handles one message from the page. */
    async handle(raw: unknown): Promise<HandleResult> {
        const m = toWebviewMessage(raw);
        if (!m || this.disposed) { return 'ignored'; }
        const { api } = this.deps.actions;
        switch (m.command) {
            case 'ready': {
                // Also sent again by a page VS Code reloaded after the view was hidden (SV-7): the figures come from
                // the scan this side already holds, so no new scan starts.
                this.generation++;
                if (this.discovery !== this.bootDiscovery) { this.post({ type: 'sessions', sessions: sessionRows(this.discovery.sessions, this.redact()) }); }
                void fillTitles(this.discovery.sessions, (x) => this.post(x), this.signal(), (r) => this.deps.labelOf(r), this.redact());
                const asked = this.pendingShow;
                this.pendingShow = undefined;
                if (asked) {
                    this.post({ type: 'show', tab: asked.tab, openId: asked.openId });
                    if (asked.openId) { return 'done'; }
                }
                if (m.restoredId && this.find(m.restoredId)) { return this.handle({ command: 'open', id: m.restoredId, fromTurn: 0 }); }
                return 'done';
            }
            case 'open': {
                const ref = this.find(m.id);
                if (!ref) { return 'ignored'; }
                try {
                    const { conv, turns } = await this.conversation(ref);
                    const page = pageTurns(turns, m.fromTurn);
                    this.post({
                        type: 'chat', id: ref.id, title: shownTitle(conv.title || this.deps.titleOf(ref), this.redact()) || ref.id.split(':')[1]?.slice(0, 8) || ref.id,
                        assistant: ref.assistant, project: conv.project ?? ref.project, startedAt: conv.startedAt, size: ref.size,
                        turns: page.turns, from: page.from, more: page.more, total: turns.length,
                    });
                } catch (e) {
                    const message = e instanceof LiteError ? e.message : 'This chat file is gone or unreadable. Refresh the list.';
                    this.post({ type: 'chatError', id: ref.id, message });
                }
                return 'done';
            }
            case 'copyCode': {
                const ref = this.find(m.id);
                if (!ref) { return 'ignored'; }
                const { turns } = await this.conversation(ref);
                const turn = turns[m.turn];
                const code = turn ? codeBlockText(turn.text, m.block) : undefined;
                if (code === undefined) { return 'ignored'; }
                await api.env.clipboard.writeText(code);
                void api.window.showInformationMessage('Axyome Lite: code copied.');
                return 'done';
            }
            case 'export': case 'copy': case 'source': case 'preview': {
                const ref = this.find(m.id);
                if (!ref) { return 'ignored'; }
                try {
                    if (m.command === 'export') { return (await exportChat(this.deps.actions, ref)) === 'refused' ? 'refused' : 'done'; }
                    if (m.command === 'copy') { await copyChat(this.deps.actions, ref); } else if (m.command === 'source') { await openSource(this.deps.actions, ref); } else { await openPreview(this.deps.actions, ref); }
                } catch (e) {
                    void api.window.showErrorMessage(`Axyome Lite: ${(e as Error).message}`);
                }
                return 'done';
            }
            case 'openLink': {
                let protocol: string;
                try { protocol = new URL(m.url).protocol; } catch { return 'ignored'; }
                if (!ALLOWED_LINK.has(protocol)) { return 'ignored'; }
                await api.env.openExternal(api.Uri.parse(m.url));
                return 'done';
            }
            case 'stats': {
                this.post({ type: 'stats', stats: await this.statsData(m.days) });
                return 'done';
            }
            case 'usage': {
                const svc = this.deps.usage;
                if (!svc) { return 'ignored'; }
                if (m.rebuild) { this.usageScan = undefined; svc.rebuild(); }
                const project = m.project;
                this.lastUsageAsk = { period: m.period, assistants: m.assistants, project };
                // #382: figures older than a minute are read again (a warm scan reads only what changed).
                const stale = this.usageScan !== undefined && (this.deps.now?.() ?? Date.now()) - this.usageAt > RESCAN_AFTER_MS;
                if (!this.usageScan || stale) {
                    this.ownScan = true;
                    let last = 0;
                    const joined = Date.now();
                    let scan: UsageScan;
                    try {
                        scan = await svc.summaries(usageRefs(this.discovery), (p, partial) => {
                            // A scan this panel joined (the status bar's) started before `joined`.
                            const elapsedMs = Date.now() - (svc.startedAt ?? joined);
                            this.post({ type: 'usageProgress', done: p.done, total: p.total, fromCache: p.fromCache, elapsedMs });
                            const t = Date.now();
                            if (t - last >= PARTIAL_EVERY_MS && p.done < p.total) {
                                last = t;
                                this.post({ type: 'usage', usage: this.usageView(partial, m.period, m.assistants, { savedAt: t }, project), partial: true });
                            }
                        });
                    } finally {
                        this.ownScan = false;
                    }
                    if (this.disposed) { return 'done'; }
                    this.usageScan = scan.aborted ? undefined : scan;
                    this.usageAt = this.deps.now?.() ?? Date.now();
                    this.post({ type: 'usage', usage: this.usageView(scan.files, m.period, m.assistants, scan, project, true), partial: false });
                    return 'done';
                }
                this.post({ type: 'usage', usage: this.usageView(this.usageScan.files, m.period, m.assistants, this.usageScan, project, true), partial: false });
                return 'done';
            }
            case 'exportAtRisk': {
                const c = this.deps.cleanup?.();
                if (!c) { return 'ignored'; }
                const risk = chatsAtRisk(this.discovery.sessions, c.days, this.deps.now?.() ?? Date.now());
                const refs = [...risk.soon, ...risk.past];
                if (!refs.length) { return 'ignored'; }
                const r = await exportMany(this.deps.actions, refs);
                if (r.result === 'refused') { return 'refused'; }
                if (r.result === 'saved' && r.folder) { this.post({ type: 'exported', count: r.count, folder: r.folder }); }
                return 'done';
            }
            case 'filterProject': {
                if (!this.usageProjects.has(m.project)) { return 'ignored'; }
                this.post({ type: 'show', tab: 'chats', filter: m.project });
                return 'done';
            }
            case 'openChat': {
                if (!this.find(m.id)) { return 'ignored'; }
                this.post({ type: 'show', tab: 'chats', openId: m.id });
                return 'done';
            }
            case 'where':
                this.post({ type: 'where', markdown: whereReportMarkdown(this.discovery) });
                return 'done';
            case 'refresh': {
                let d: Discovery;
                this.post({ type: 'busy', what: 'listing', on: true });
                try {
                    d = await this.deps.refresh();
                } finally {
                    this.post({ type: 'busy', what: 'listing', on: false });
                }
                this.sessionsChanged(d);
                return 'done';
            }
            case 'xm':
                await xmHandoff(api);
                return 'done';
            case 'welcomeDone':
                await this.deps.actions.globalState.update(WELCOME_KEY, true);
                return 'done';
            case 'wrapped':
                await api.commands.executeCommand('axyomeLite.showWrapped');
                return 'done';
            case 'saveCard':
                return this.saveCard(m.svg, m.png);
            case 'exportReport':
                return this.exportReport(m.includeProjects);
            case 'openFile':
                return this.openFile(m.index);
            case 'copyCardText': {
                if (!this.lastData) { return 'ignored'; }
                await api.env.clipboard.writeText(periodCardText(cardFigures(this.lastData)));
                void api.window.showInformationMessage('Axyome Lite: summary copied.');
                return 'done';
            }
        }
    }
}

/** Handles one message from the page of `panel` (exported for tests). */
export function handleChatsMessage(panel: ChatsPanel, msg: unknown): Promise<HandleResult> {
    return panel.handle(msg);
}
