/**
 * What can be done with one chat: open it formatted (Markdown preview), open its Markdown source, export it, copy it.
 * The Chats view and the Chats panel both call these, so the two behave the same.
 */
import * as fs from 'fs';
import * as path from 'path';
import type * as vscodeTypes from 'vscode';
import { type SessionRef } from '../model';
import { storeRoots, type Discovery } from '../locate';
import { exportTargetProblem } from '../locate/safe-path';
import { readConversation } from '../read';
import { renderConversationMarkdown } from '../render/markdown';
import type { ConversationDocumentProvider } from './preview';
import { maybeShowXmHint } from './xm-handoff';

export type OpenChatIn = 'panel' | 'preview';

export interface Settings {
    redact: boolean;
    footer: boolean;
    extra: string[];
    codexHome: string;
    days: number;
    openChatIn: OpenChatIn;
}

export function readSettings(api: Pick<typeof vscodeTypes, 'workspace'>): Settings {
    const c = api.workspace.getConfiguration('axyomeLite');
    return {
        redact: c.get<boolean>('export.redactSecrets', true),
        footer: c.get<boolean>('export.footer', true),
        extra: c.get<string[]>('extraVsCodeUserDirs', []),
        codexHome: c.get<string>('codexHome', ''),
        days: c.get<number>('dashboard.days', 30),
        openChatIn: c.get<string>('openChatIn', 'panel') === 'preview' ? 'preview' : 'panel',
    };
}

export interface ActionDeps {
    api: typeof vscodeTypes;
    docs: ConversationDocumentProvider;
    globalState: vscodeTypes.Memento;
    current(): Promise<Discovery>;
}

export function safeFileName(title: string): string {
    return (title.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chat') + '.md';
}

export async function renderChat(deps: ActionDeps, ref: SessionRef): Promise<{ md: string; title: string }> {
    const s = readSettings(deps.api);
    const conv = await readConversation(ref);
    return { md: renderConversationMarkdown(conv, { redact: s.redact, footer: s.footer }), title: conv.title };
}

async function putDocument(deps: ActionDeps, ref: SessionRef): Promise<vscodeTypes.Uri> {
    const { md } = await renderChat(deps, ref);
    return deps.api.Uri.parse(deps.docs.put(`${ref.id.replace(':', '/')}.md`, md));
}

/** The Markdown source in a text editor tab (the 0.1.x behaviour). */
export async function openSource(deps: ActionDeps, ref: SessionRef): Promise<void> {
    const uri = await putDocument(deps, ref);
    const doc = await deps.api.workspace.openTextDocument(uri);
    await deps.api.languages.setTextDocumentLanguage(doc, 'markdown');
    await deps.api.window.showTextDocument(doc, { preview: true });
}

/** The chat formatted, in VS Code's own Markdown preview; the source editor when the preview is not available. */
export async function openPreview(deps: ActionDeps, ref: SessionRef): Promise<'preview' | 'source'> {
    const uri = await putDocument(deps, ref);
    try {
        await deps.api.commands.executeCommand('markdown.showPreview', uri);
        return 'preview';
    } catch {
        const doc = await deps.api.workspace.openTextDocument(uri);
        await deps.api.languages.setTextDocumentLanguage(doc, 'markdown');
        await deps.api.window.showTextDocument(doc, { preview: true });
        return 'source';
    }
}

export async function exportChat(deps: ActionDeps, ref: SessionRef): Promise<'saved' | 'cancelled' | 'refused'> {
    const { api } = deps;
    const { md, title } = await renderChat(deps, ref);
    const folder = api.workspace.workspaceFolders?.[0]?.uri;
    const target = await api.window.showSaveDialog({
        defaultUri: folder ? api.Uri.joinPath(folder, safeFileName(title)) : undefined,
        filters: { Markdown: ['md'] },
        saveLabel: 'Export chat',
    });
    if (!target) { return 'cancelled'; }
    // The save dialog already confirmed any overwrite, so force is true; the store check still applies.
    const problem = exportTargetProblem(target.fsPath, storeRoots(await deps.current()), true);
    if (problem) { void api.window.showErrorMessage(`Axyome Lite: ${problem}`); return 'refused'; }
    fs.writeFileSync(target.fsPath, md, 'utf8');
    void api.window.showInformationMessage(`Axyome Lite: exported to ${path.basename(target.fsPath)}`);
    await maybeShowXmHint(api, deps.globalState);
    return 'saved';
}

/**
 * Asks for a folder and exports each chat into it as Markdown (the Usage tab's "Export these to Markdown…").
 * The folder is checked like a single export: never inside an assistant's own store. Existing files are not
 * overwritten: a name already taken gets the chat's short id.
 */
export async function exportMany(deps: ActionDeps, refs: readonly SessionRef[]): Promise<{ result: 'saved' | 'cancelled' | 'refused'; count: number; folder?: string }> {
    const { api } = deps;
    const picked = await api.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: `Export ${refs.length} chats here` });
    const folder = picked?.[0]?.fsPath;
    if (!folder) { return { result: 'cancelled', count: 0 }; }
    const roots = storeRoots(await deps.current());
    const problem = exportTargetProblem(path.join(folder, 'chat.md'), roots, true);
    if (problem) { void api.window.showErrorMessage(`Axyome Lite: ${problem}`); return { result: 'refused', count: 0, folder }; }
    let count = 0;
    for (const ref of refs) {
        try {
            const { md, title } = await renderChat(deps, ref);
            let target = path.join(folder, safeFileName(title));
            if (fs.existsSync(target)) { target = path.join(folder, safeFileName(`${title} ${ref.id.split(':')[1]?.slice(0, 8) ?? ''}`)); }
            if (fs.existsSync(target) || exportTargetProblem(target, roots, false)) { continue; }
            fs.writeFileSync(target, md, 'utf8');
            count += 1;
        } catch { /* one unreadable chat does not stop the others */ }
    }
    void api.window.showInformationMessage(`Axyome Lite: exported ${count} of ${refs.length} chats to ${folder}`);
    return { result: 'saved', count, folder };
}

export async function copyChat(deps: ActionDeps, ref: SessionRef): Promise<void> {
    const { md } = await renderChat(deps, ref);
    await deps.api.env.clipboard.writeText(md);
    void deps.api.window.showInformationMessage('Axyome Lite: conversation copied as Markdown.');
}
