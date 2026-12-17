/** Axyome Lite activation: Lite's sidebar (one view, the dashboard), the status-bar item and the commands. The Chats tree's provider stays as the dashboard list's title cache. */
// Type-only: the runtime module is loaded in activate(), so tests can inject the API (no vitest alias config).
import type * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { LiteError, type SessionRef } from './model';
import { discoverAll, storeRoots, whereReportMarkdown, type Discovery } from './locate';
import { claudeRetentionNote, collectWrapped, RETENTION_NOTE, wrappedTokens } from './stats/wrapped';
import { renderWrappedSvg, wrappedSummaryText } from './render/wrapped-svg';
import { showWrappedPanel } from './vscode/wrapped-panel';
import { ChatsTreeProvider, type ChatNode } from './vscode/chats-tree';
import { ChatsPanel, type PanelDeps } from './vscode/chats-panel';
import { DASHBOARD_VIEW, DashboardViewProvider } from './vscode/dashboard-view';
import { copyChat, exportChat, openSource, readSettings, type ActionDeps } from './vscode/actions';
import { ConversationDocumentProvider, PREVIEW_SCHEME } from './vscode/preview';
import { isXmInstalled, xmHandoff } from './vscode/xm-handoff';
import { CACHE_FILE } from './usage/cache';
import { readCleanupPeriod } from './usage/retention';
import { usageRefs } from './usage/scan';
import { UsageService } from './usage/worker';
import { limitLevelsOf, modeOf, OPEN_DASHBOARD, StatusBarController } from './vscode/status-bar';
import { chatIdOfUri, registerLiteTools } from './vscode/lm-tools';

/** dist/usage-worker.js beside dist/extension.js; absent when running from source (the scan then runs in process). */
export function workerPathFor(dir: string, exists: (p: string) => boolean = fs.existsSync): string | undefined {
    const p = path.join(dir, 'usage-worker.js');
    return exists(p) ? p : undefined;
}

export const COMMANDS = [
    'axyomeLite.showChats',
    'axyomeLite.openChats',
    'axyomeLite.whereAreMyChats',
    'axyomeLite.openConversation',
    'axyomeLite.openConversationSource',
    'axyomeLite.exportConversation',
    'axyomeLite.copyConversation',
    'axyomeLite.searchAllChats',
    'axyomeLite.showDashboard',
    'axyomeLite.refresh',
    'axyomeLite.showWrapped',
    'axyomeLite.openDashboard',
] as const;

/** Same chats with the same sizes and dates (a scan's listing that changes nothing is not posted again). */
export function sameListing(a: Discovery | undefined, b: Discovery): boolean {
    if (!a || a.sessions.length !== b.sessions.length) { return false; }
    const key = (d: Discovery): string => d.sessions.map((x) => `${x.id}|${x.size}|${x.mtimeMs}`).sort().join('\n');
    return key(a) === key(b);
}

function refOf(arg: unknown, sessions: readonly SessionRef[]): SessionRef | undefined {
    if (typeof arg === 'string') { return sessions.find((s) => s.id === arg); }
    const node = arg as ChatNode | undefined;
    return node && node.kind === 'conversation' ? node.ref : undefined;
}

export function activate(context: vscode.ExtensionContext, api: typeof vscode = require('vscode') as typeof vscode): void {
    const tree = new ChatsTreeProvider(api);
    const docs = new ConversationDocumentProvider();
    let discovery: Discovery | undefined;

    const refresh = async (): Promise<Discovery> => {
        const s = readSettings(api);
        const list = (): Promise<Discovery> => discoverAll({ extraVsCodeUserDirs: s.extra, codexHomeSetting: s.codexHome });
        // PB-7: VS Code's own progress line on the Chats view while every store is listed.
        discovery = api.window.withProgress ? await api.window.withProgress({ location: { viewId: DASHBOARD_VIEW } }, list) : await list();
        tree.setSessions(discovery.sessions);
        return discovery;
    };
    const current = async (): Promise<Discovery> => discovery ?? refresh();
    const actions: ActionDeps = { api, docs, globalState: context.globalState, current };
    let log: vscode.OutputChannel | undefined;
    const storageDir = context.globalStorageUri?.fsPath;
    const usage = storageDir ? new UsageService({
        storageDir,
        workerPath: workerPathFor(__dirname),
        cacheEnabled: () => api.workspace.getConfiguration('axyomeLite').get<boolean>('usage.cache', true),
        log: (line) => { log ??= api.window.createOutputChannel('Axyome Lite'); log.appendLine(line); },
        // #382: every scan lists the chats again, in the worker (listing reads the disk synchronously: never here),
        // so the status bar and the dashboard count what was written since VS Code started.
        discover: () => { const s = readSettings(api); return { extraVsCodeUserDirs: [...s.extra], codexHomeSetting: s.codexHome }; },
        onListing: (d) => {
            if (sameListing(discovery, d)) { return; }
            discovery = d;
            tree.updateSessions(d.sessions);
            const panel = ChatsPanel.current;
            if (panel && !panel.isDisposed) { panel.listingChanged(d); }
        },
    }) : undefined;
    const panelDeps: PanelDeps = {
        actions, refresh, titleOf: (r) => tree.titleOf(r), labelOf: (r) => tree.labelOf(r),
        usage,
        cleanup: () => readCleanupPeriod(os.homedir()),
        cacheBytes: () => { try { return storageDir ? fs.statSync(path.join(storageDir, CACHE_FILE)).size : null; } catch { return null; } },
        version: (context.extension?.packageJSON as { version?: string } | undefined)?.version,
        xmInstalled: () => isXmInstalled(api),
    };

    const withRef = (fn: (ref: SessionRef) => Promise<unknown>) => async (arg: unknown): Promise<void> => {
        const d = await current();
        const ref = refOf(arg, d.sessions);
        if (!ref) { void api.window.showWarningMessage("Axyome Lite: open the chat from the dashboard's Chats tab."); return; }
        try { await fn(ref); } catch (e) {
            void api.window.showErrorMessage(`Axyome Lite: ${e instanceof LiteError ? e.message : (e as Error).message}`);
        }
    };

    context.subscriptions.push(
        // SV-2, SV-3: the dashboard docked in Lite's own sidebar, as a webview view.
        api.window.registerWebviewViewProvider(DASHBOARD_VIEW, new DashboardViewProvider(panelDeps)),
        api.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, docs),
        // The Chats list is hidden by default (it repeats the dashboard's Chats tab), so "Show my chats" opens that tab.
        api.commands.registerCommand('axyomeLite.showChats', async () => { await ChatsPanel.show(panelDeps, 'chats'); }),
        api.commands.registerCommand('axyomeLite.openChats', async () => { await ChatsPanel.show(panelDeps, 'chats'); }),
        api.commands.registerCommand('axyomeLite.refresh', async () => {
            const d = await refresh();
            const panel = ChatsPanel.current;
            if (panel && !panel.isDisposed) { panel.sessionsChanged(d); }
        }),
        api.commands.registerCommand('axyomeLite.whereAreMyChats', async () => {
            const uri = api.Uri.parse(docs.put('where-are-my-chats.md', whereReportMarkdown(await current())));
            const doc = await api.workspace.openTextDocument(uri);
            await api.languages.setTextDocumentLanguage(doc, 'markdown');
            await api.window.showTextDocument(doc, { preview: true });
        }),
        // A chat opens in the dashboard's Chats tab; "Open as preview" above it opens VS Code's Markdown preview.
        api.commands.registerCommand('axyomeLite.openConversation', withRef(async (ref) => { await ChatsPanel.show(panelDeps, 'chats', ref.id); })),
        // #410: the chat links in Copilot's replies (#liteChats) are vscode://axyome-ai.axyome-lite/open/<id> links.
        api.window.registerUriHandler({ handleUri: async (uri) => { const id = chatIdOfUri(uri); if (id) { await api.commands.executeCommand('axyomeLite.openConversation', id); } } }),
        api.commands.registerCommand('axyomeLite.openConversationSource', withRef((ref) => openSource(actions, ref))),
        api.commands.registerCommand('axyomeLite.exportConversation', withRef((ref) => exportChat(actions, ref))),
        api.commands.registerCommand('axyomeLite.copyConversation', withRef((ref) => copyChat(actions, ref))),
        api.commands.registerCommand('axyomeLite.searchAllChats', async () => { await xmHandoff(api); }),
        api.commands.registerCommand('axyomeLite.showDashboard', async () => { await ChatsPanel.show(panelDeps, 'home'); }),
        api.commands.registerCommand(OPEN_DASHBOARD, async () => { await ChatsPanel.show(panelDeps, 'home'); }),
        api.commands.registerCommand('axyomeLite.showWrapped', async () => {
            const d = await refresh();
            const now = Date.now();
            const year = new Date(now).getFullYear();
            const stats = collectWrapped(d.sessions, { year });
            if (stats.total === 0) { void api.window.showInformationMessage(`Axyome Lite: no chats found for ${year} on this machine.`); return; }
            // PB-10: reading the year's chats for tokens shows a notification with its count and Cancel.
            const read = (onProgress?: (done: number, total: number) => void, signal?: { aborted: boolean }): ReturnType<typeof wrappedTokens> =>
                wrappedTokens(d.sessions, { year, now, claudeSubagentFiles: d.claudeSubagents, onProgress, signal });
            let cancelled = false;
            const tokens = !api.window.withProgress ? await read() : await api.window.withProgress(
                { location: api.ProgressLocation.Notification, title: `Axyome Lite: My AI coding year ${year}`, cancellable: true },
                (progress, token) => {
                    let last = 0;
                    const signal = { get aborted(): boolean { cancelled = token.isCancellationRequested; return cancelled; } };
                    return read((done, total) => {
                        if (total > 0) { progress.report({ increment: (100 * (done - last)) / total, message: `Reading your ${year} chats: ${done} of ${total}` }); }
                        last = done;
                    }, signal);
                },
            );
            if (cancelled) { return; }
            showWrappedPanel(api, {
                svg: renderWrappedSvg(stats, tokens),
                text: wrappedSummaryText(stats, tokens),
                year,
                note: claudeRetentionNote(d.sessions, now) ? RETENTION_NOTE : undefined,
            }, storeRoots(d));
        }),
        { dispose: () => { usage?.abort(); log?.dispose(); } },
    );
    // LD-7: the status-bar item (setting axyomeLite.statusBar: today, codex, off). With `off`: no item, timer or scan.
    // In mode codex the item takes the warning or error colour at axyomeLite.codexLimitWarning / codexLimitError.
    if (usage) {
        const status = new StatusBarController({
            api,
            usage,
            refs: async () => usageRefs(await current()),
            mode: () => modeOf(api.workspace.getConfiguration('axyomeLite').get<string>('statusBar', 'today')),
            cacheEnabled: () => api.workspace.getConfiguration('axyomeLite').get<boolean>('usage.cache', true),
            levels: () => { const c = api.workspace.getConfiguration('axyomeLite'); return limitLevelsOf(c.get<number>('codexLimitWarning'), c.get<number>('codexLimitError')); },
            log: (line) => { log ??= api.window.createOutputChannel('Axyome Lite'); log.appendLine(line); },
        });
        status.start();
        context.subscriptions.push(
            status,
            api.workspace.onDidChangeConfiguration((e) => { if (['axyomeLite.statusBar', 'axyomeLite.usage.cache', 'axyomeLite.codexLimitWarning', 'axyomeLite.codexLimitError'].some((k) => e.affectsConfiguration(k))) { status.start(); } }),
        );
        // Copilot agent-mode tools (VS Code 1.95+; none on older editors): usage, credits this month, find a chat by title.
        context.subscriptions.push(...registerLiteTools(api, {
            usage,
            refs: async () => usageRefs(await current()),
            current,
            titleOf: (r) => tree.titleOf(r),
            labelOf: (r) => tree.labelOf(r),
            uriScheme: api.env.uriScheme,
        }));
    }
    void refresh();
}

export function deactivate(): void { /* nothing to release: Lite holds no files open */ }
