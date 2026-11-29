/** Axyome Lite activation: the Chats view, the Chats panel and the commands. */
// Type-only: the runtime module is loaded in activate(), so tests can inject the API (no vitest alias config).
import type * as vscode from 'vscode';
import { LiteError, type SessionRef } from './model';
import { discoverAll, storeRoots, whereReportMarkdown, type Discovery } from './locate';
import { claudeRetentionNote, collectWrapped, RETENTION_NOTE, wrappedTokens } from './stats/wrapped';
import { renderWrappedSvg, wrappedSummaryText } from './render/wrapped-svg';
import { showWrappedPanel } from './vscode/wrapped-panel';
import { ChatsTreeProvider, type ChatNode } from './vscode/chats-tree';
import { ChatsPanel, type PanelDeps } from './vscode/chats-panel';
import { copyChat, exportChat, openPreview, openSource, readSettings, type ActionDeps } from './vscode/actions';
import { ConversationDocumentProvider, PREVIEW_SCHEME } from './vscode/preview';
import { xmHandoff } from './vscode/xm-handoff';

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
] as const;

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
        discovery = await discoverAll({ extraVsCodeUserDirs: s.extra, codexHomeSetting: s.codexHome });
        tree.setSessions(discovery.sessions);
        return discovery;
    };
    const current = async (): Promise<Discovery> => discovery ?? refresh();
    const actions: ActionDeps = { api, docs, globalState: context.globalState, current };
    const panelDeps: PanelDeps = { actions, refresh, titleOf: (r) => tree.titleOf(r), labelOf: (r) => tree.labelOf(r) };

    const withRef = (fn: (ref: SessionRef) => Promise<unknown>) => async (arg: unknown): Promise<void> => {
        const d = await current();
        const ref = refOf(arg, d.sessions);
        if (!ref) { void api.window.showWarningMessage('Axyome Lite: pick a conversation in the Chats view.'); return; }
        try { await fn(ref); } catch (e) {
            void api.window.showErrorMessage(`Axyome Lite: ${e instanceof LiteError ? e.message : (e as Error).message}`);
        }
    };

    context.subscriptions.push(
        api.window.registerTreeDataProvider('axyomeLite.chats', tree),
        api.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, docs),
        api.commands.registerCommand('axyomeLite.showChats', async () => { await api.commands.executeCommand('axyomeLite.chats.focus'); }),
        api.commands.registerCommand('axyomeLite.openChats', async () => { await ChatsPanel.show(panelDeps, 'chats'); }),
        api.commands.registerCommand('axyomeLite.refresh', async () => { await refresh(); }),
        api.commands.registerCommand('axyomeLite.whereAreMyChats', async () => {
            const uri = api.Uri.parse(docs.put('where-are-my-chats.md', whereReportMarkdown(await current())));
            const doc = await api.workspace.openTextDocument(uri);
            await api.languages.setTextDocumentLanguage(doc, 'markdown');
            await api.window.showTextDocument(doc, { preview: true });
        }),
        // A click on a chat: the Chats panel, or VS Code's Markdown preview (setting axyomeLite.openChatIn).
        api.commands.registerCommand('axyomeLite.openConversation', withRef(async (ref) => {
            if (readSettings(api).openChatIn === 'panel') { await ChatsPanel.show(panelDeps, 'chats', ref.id); } else { await openPreview(actions, ref); }
        })),
        api.commands.registerCommand('axyomeLite.openConversationSource', withRef((ref) => openSource(actions, ref))),
        api.commands.registerCommand('axyomeLite.exportConversation', withRef((ref) => exportChat(actions, ref))),
        api.commands.registerCommand('axyomeLite.copyConversation', withRef((ref) => copyChat(actions, ref))),
        api.commands.registerCommand('axyomeLite.searchAllChats', async () => { await xmHandoff(api); }),
        api.commands.registerCommand('axyomeLite.showDashboard', async () => { await ChatsPanel.show(panelDeps, 'stats'); }),
        api.commands.registerCommand('axyomeLite.showWrapped', async () => {
            const d = await refresh();
            const now = Date.now();
            const year = new Date(now).getFullYear();
            const stats = collectWrapped(d.sessions, { year });
            if (stats.total === 0) { void api.window.showInformationMessage(`Axyome Lite: no chats found for ${year} on this machine.`); return; }
            const tokens = await wrappedTokens(d.sessions, { year, now, claudeSubagentFiles: d.claudeSubagents });
            showWrappedPanel(api, {
                svg: renderWrappedSvg(stats, tokens),
                text: wrappedSummaryText(stats, tokens),
                year,
                note: claudeRetentionNote(d.sessions, now) ? RETENTION_NOTE : undefined,
            }, storeRoots(d));
        }),
    );
    void refresh();
}

export function deactivate(): void { /* nothing to release: Lite holds no files open */ }
