/**
 * The Chats panel: a filterable list of every chat, a reader that shows each message's Markdown formatted, the
 * "My chats" figures as charts, and the "Where are my chats?" report.
 *
 * The page runs one script, inlined with a nonce; it loads nothing and has no network access. Chat text reaches it
 * as data and is rendered with textContent only. The page names chats by id; this side checks each id against its own
 * list and never takes a path from the page. Writes happen only through the save dialog of "Export".
 */
import { randomBytes } from 'crypto';
import type * as vscodeTypes from 'vscode';
import { LiteError, type Conversation, type SessionRef } from '../model';
import type { Peek } from '../read';
import { whereReportMarkdown, type Discovery } from '../locate';
import { readConversation } from '../read';
import { codeBlockText } from '../render/md-blocks';
import { pageTurns } from '../render/pages';
import { redactForExport } from '../render/redact';
import { collectChatStats } from '../stats/collect';
import { sumRecentTokens, type RecentTokens } from '../stats/tokens';
import { copyChat, exportChat, openPreview, openSource, readSettings, type ActionDeps } from './actions';
import { toWebviewMessage, type Boot, type ChatTurn, type HostMessage, type SessionRow, type StatsData, type Tab } from './chats-protocol';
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
    tokens?: (d: Discovery, signal: { readonly aborted: boolean }) => Promise<RecentTokens>;
    now?: () => number;
}

export type HandleResult = 'done' | 'ignored' | 'refused';

/** JSON that is safe inside a <script> element: no `<`, and no line separators. */
export function jsonForScript(v: unknown): string {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function renderChatsShell(boot: Boot, nonce: string, js: string = WEBVIEW_JS, css: string = WEBVIEW_CSS): string {
    const csp = `default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';`;
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
        + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
        + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Chats</title>'
        + `<style nonce="${nonce}">${css}</style></head><body><div id="app"></div>`
        + `<script type="application/json" id="boot">${jsonForScript(boot)}</script>`
        + `<script nonce="${nonce}">${js}</script></body></html>`;
}

/** The list rows. A Claude Code project is sent later by fillTitles (the store's folder name is a slug, #369). */
export function sessionRows(sessions: readonly SessionRef[]): SessionRow[] {
    return [...sessions]
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .map((s) => ({ id: s.id, assistant: s.assistant, project: s.assistant === 'claude' ? undefined : s.project, title: s.title, mtimeMs: s.mtimeMs, size: s.size }));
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
): Promise<void> {
    const todo = [...sessions].filter((s) => !s.title || s.assistant === 'claude').sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = 0; i < todo.length; i += TITLE_BATCH) {
        if (signal.aborted) { return; }
        const titles: Record<string, string> = {};
        const projects: Record<string, string> = {};
        for (const s of todo.slice(i, i + TITLE_BATCH)) {
            const l = labelOf(s);
            if (l.title) { titles[s.id] = l.title; }
            if (l.project) { projects[s.id] = l.project; }
        }
        if (signal.aborted) { return; }
        post({ type: 'titles', titles, projects });
        await new Promise<void>((r) => setImmediate(r));
    }
}

const ALLOWED_LINK = new Set(['http:', 'https:', 'mailto:']);

export class ChatsPanel {
    static current: ChatsPanel | undefined;
    private disposed = false;
    private generation = 0;
    private cache: { key: string; conv: Conversation; turns: ChatTurn[] } | undefined;
    private tokens: RecentTokens | undefined;
    private tokensStarted = false;

    constructor(private readonly panel: vscodeTypes.WebviewPanel, private readonly deps: PanelDeps, private discovery: Discovery) {
        panel.onDidDispose(() => { this.disposed = true; if (ChatsPanel.current === this) { ChatsPanel.current = undefined; } });
    }

    static async show(deps: PanelDeps, tab: Tab = 'chats', openId?: string): Promise<ChatsPanel> {
        const cur = ChatsPanel.current;
        if (cur && !cur.disposed) {
            cur.panel.reveal();
            cur.post({ type: 'show', tab, openId });
            return cur;
        }
        const { api } = deps.actions;
        const d = await deps.actions.current();
        const panel = api.window.createWebviewPanel('axyomeLite.chats', 'Chats', api.ViewColumn.Active, {
            enableScripts: true,
            enableFindWidget: true,
            enableCommandUris: false,
            localResourceRoots: [],
        });
        const p = new ChatsPanel(panel, deps, d);
        ChatsPanel.current = p;
        const s = readSettings(api);
        panel.webview.onDidReceiveMessage((m: unknown) => { void p.handle(m); });
        panel.webview.html = renderChatsShell({ tab, sessions: sessionRows(d.sessions), days: s.days, redact: s.redact, openId }, randomBytes(16).toString('base64'));
        return p;
    }

    get isDisposed(): boolean { return this.disposed; }

    post(m: HostMessage): void {
        if (!this.disposed) { void this.panel.webview.postMessage(m); }
    }

    private signal(): { readonly aborted: boolean } {
        const gen = this.generation;
        const self = this;
        return { get aborted(): boolean { return self.disposed || self.generation !== gen; } };
    }

    private find(id: string): SessionRef | undefined {
        return this.discovery.sessions.find((s) => s.id === id);
    }

    private async conversation(ref: SessionRef): Promise<{ conv: Conversation; turns: ChatTurn[] }> {
        const redact = readSettings(this.deps.actions.api).redact;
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
                return { id: l.id, assistant: l.assistant, size: l.size, title: l.title ?? (ref ? this.deps.titleOf(ref) : undefined) };
            }),
            tokens: this.tokens ? { claude: this.tokens.claude, codex: this.tokens.codex } : 'counting',
        };
    }

    /** Handles one message from the page. */
    async handle(raw: unknown): Promise<HandleResult> {
        const m = toWebviewMessage(raw);
        if (!m || this.disposed) { return 'ignored'; }
        const { api } = this.deps.actions;
        switch (m.command) {
            case 'ready': {
                this.generation++;
                void fillTitles(this.discovery.sessions, (x) => this.post(x), this.signal(), (r) => this.deps.labelOf(r));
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
                        type: 'chat', id: ref.id, title: conv.title || this.deps.titleOf(ref) || ref.id.split(':')[1]?.slice(0, 8) || ref.id,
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
                if (!this.tokens && !this.tokensStarted) {
                    this.tokensStarted = true;
                    const d = this.discovery;
                    const count = this.deps.tokens ?? ((dd, signal) => sumRecentTokens(dd.sessions, { signal, claudeSubagentFiles: dd.claudeSubagents }));
                    this.tokens = await count(d, this.signal());
                    this.post({ type: 'stats', stats: await this.statsData(m.days) });
                }
                return 'done';
            }
            case 'where':
                this.post({ type: 'where', markdown: whereReportMarkdown(this.discovery) });
                return 'done';
            case 'refresh': {
                this.discovery = await this.deps.refresh();
                this.cache = undefined;
                this.generation++;
                this.post({ type: 'sessions', sessions: sessionRows(this.discovery.sessions) });
                void fillTitles(this.discovery.sessions, (x) => this.post(x), this.signal(), (r) => this.deps.labelOf(r));
                return 'done';
            }
            case 'xm':
                await xmHandoff(api);
                return 'done';
            case 'wrapped':
                await api.commands.executeCommand('axyomeLite.showWrapped');
                return 'done';
        }
    }
}

/** Handles one message from the page of `panel` (exported for tests). */
export function handleChatsMessage(panel: ChatsPanel, msg: unknown): Promise<HandleResult> {
    return panel.handle(msg);
}
