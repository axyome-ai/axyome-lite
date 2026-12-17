/**
 * A recording mock of the VS Code API surface Axyome Lite uses (signatures as in @types/vscode 1.90).
 * Each call is recorded in `calls`, so tests assert real side effects. Create a fresh mock per test.
 */
import * as path from 'path';

export interface Recorded { name: string; args: unknown[] }

export function createVscodeMock(opts: { xmInstalled?: boolean; saveTarget?: string; openFolder?: string; config?: Record<string, unknown>; pick?: string; cancelAfterReports?: number; lm?: boolean } = {}) {
    const calls: Recorded[] = [];
    const commands = new Map<string, (...a: unknown[]) => unknown>();
    const state = new Map<string, unknown>();

    class Uri {
        constructor(readonly scheme: string, readonly path: string, readonly fsPath: string) {}
        static parse(s: string): Uri {
            const i = s.indexOf(':');
            const scheme = s.slice(0, i);
            const rest = s.slice(i + 1);
            return new Uri(scheme, rest, rest);
        }
        static file(p: string): Uri { return new Uri('file', p.replace(/\\/g, '/'), p); }
        static joinPath(base: Uri, ...parts: string[]): Uri { return Uri.file(path.join(base.fsPath, ...parts)); }
        toString(): string { return `${this.scheme}:${this.path}`; }
    }

    class EventEmitter<T> {
        private listeners: ((e: T) => void)[] = [];
        readonly event = (l: (e: T) => void): { dispose(): void } => { this.listeners.push(l); return { dispose: () => undefined }; };
        fire(e: T): void { for (const l of this.listeners) { l(e); } calls.push({ name: 'EventEmitter.fire', args: [e] }); }
        dispose(): void { this.listeners = []; }
    }

    class TreeItem {
        description?: string;
        tooltip?: string;
        contextValue?: string;
        command?: { command: string; title: string; arguments?: unknown[] };
        constructor(readonly label: string, readonly collapsibleState: number) {}
    }

    const panels: { html: string; disposeHandlers: (() => void)[]; revealed: number; messageHandlers: ((m: unknown) => void)[]; posted: unknown[]; options: unknown; viewType?: string; visible?: boolean; reloads?: number }[] = [];
    /** Webview view providers (SV-*), and the views they resolved: `<id>.focus` resolves or shows one. */
    const uriHandlers: { handleUri(u: unknown): unknown }[] = [];
    const viewProviders = new Map<string, { resolveWebviewView(view: unknown, ctx: unknown, token: unknown): unknown }>();
    const views = new Map<string, (typeof panels)[number]>();
    const focusView = async (id: string): Promise<void> => {
        const known = views.get(id);
        if (known) {
            known.revealed += 1;
            // A hidden view without retainContextWhenHidden reloads its page when shown (the test posts `ready`).
            if (!known.visible) { known.visible = true; known.reloads = (known.reloads ?? 0) + 1; }
            return;
        }
        const provider = viewProviders.get(id);
        if (!provider) { return; }
        const p: (typeof panels)[number] = { html: '', disposeHandlers: [], revealed: 1, messageHandlers: [], posted: [], options: undefined, viewType: id, visible: true, reloads: 0 };
        panels.push(p);
        views.set(id, p);
        const view = {
            webview: {
                get html() { return p.html; }, set html(v: string) { p.html = v; },
                get options() { return p.options; }, set options(v: unknown) { p.options = v; },
                onDidReceiveMessage: (h: (m: unknown) => void) => { p.messageHandlers.push(h); return { dispose: () => undefined }; },
                postMessage: async (m: unknown): Promise<boolean> => { p.posted.push(m); return true; },
                cspSource: 'vscode-webview://mock',
            },
            get visible() { return p.visible === true; },
            onDidDispose: (h: () => void) => { p.disposeHandlers.push(h); return { dispose: () => undefined }; },
        };
        await provider.resolveWebviewView(view, { state: undefined }, { isCancellationRequested: false });
    };
    /** Status-bar items as created (LD-7): what the item shows, and whether it is shown or disposed. */
    const statusItems: { id: string; alignment: number; priority: number | undefined; name?: string; text: string; tooltip?: string; command?: string; backgroundColor?: { id: string }; shown: boolean; disposed: boolean }[] = [];
    const windowStateListeners: ((s: { focused: boolean }) => void)[] = [];
    /** window.withProgress runs (PB-*): the options and every report. `cancelAfterReports` presses Cancel. */
    const progressRuns: { options: { location: unknown; title?: string; cancellable?: boolean }; reports: { increment?: number; message?: string }[] }[] = [];
    const configListeners: ((e: { affectsConfiguration(s: string): boolean }) => void)[] = [];
    /** Language-model tools (VS Code 1.95+), only with `lm: true`: without it the mock is VS Code 1.90, which has no `vscode.lm`. */
    const lmTools = new Map<string, { invoke(o: unknown, t: unknown): Promise<unknown>; prepareInvocation?(o: unknown, t: unknown): unknown }>();
    class LanguageModelTextPart { constructor(readonly value: string) {} }
    class LanguageModelToolResult { constructor(readonly content: unknown[]) {} }
    const lmApi = opts.lm ? {
        lm: {
            registerTool: (name: string, tool: { invoke(o: unknown, t: unknown): Promise<unknown> }) => {
                calls.push({ name: 'lm.registerTool', args: [name] });
                lmTools.set(name, tool);
                return { dispose: () => { lmTools.delete(name); } };
            },
        },
        LanguageModelTextPart,
        LanguageModelToolResult,
    } : {};

    const api = {
        calls,
        commandsRegistered: commands,
        globalStateMap: state,
        panels,
        views,
        /** Handlers given to window.registerUriHandler (VS Code passes the link with its path decoded). */
        uriHandlers,
        /** Hides a resolved view (the user switched to another sidebar): its page is gone until shown again. */
        hideView: (id: string): void => { const v = views.get(id); if (v) { v.visible = false; } },
        statusItems,
        progressRuns,
        lmTools,
        ...lmApi,
        ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
        /** Fires window.onDidChangeWindowState. */
        fireWindowState: (focused: boolean): void => { for (const l of [...windowStateListeners]) { l({ focused }); } },
        /** Fires workspace.onDidChangeConfiguration for one setting. */
        fireConfigChange: (setting: string): void => { for (const l of [...configListeners]) { l({ affectsConfiguration: (s: string) => s === setting }); } },
        Uri,
        EventEmitter,
        TreeItem,
        ThemeIcon: class { constructor(readonly id: string) {} },
        ThemeColor: class { constructor(readonly id: string) {} },
        TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
        ViewColumn: { Active: -1, One: 1 },
        StatusBarAlignment: { Left: 1, Right: 2 },
        extensions: {
            getExtension: (id: string): unknown => { calls.push({ name: 'extensions.getExtension', args: [id] }); return opts.xmInstalled ? { id } : undefined; },
        },
        commands: {
            registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => { commands.set(id, fn); return { dispose: () => commands.delete(id) }; },
            executeCommand: async (id: string, ...args: unknown[]): Promise<unknown> => {
                calls.push({ name: 'commands.executeCommand', args: [id, ...args] });
                if (id.endsWith('.focus') && viewProviders.has(id.slice(0, -'.focus'.length))) { return focusView(id.slice(0, -'.focus'.length)); }
                const fn = commands.get(id);
                return fn ? fn(...args) : undefined;
            },
        },
        env: {
            uriScheme: 'vscode',
            openExternal: async (u: Uri): Promise<boolean> => { calls.push({ name: 'env.openExternal', args: [u.toString()] }); return true; },
            clipboard: { writeText: async (t: string): Promise<void> => { calls.push({ name: 'env.clipboard.writeText', args: [t] }); } },
        },
        window: {
            registerUriHandler: (h: { handleUri(u: unknown): unknown }) => { calls.push({ name: 'window.registerUriHandler', args: [h] }); uriHandlers.push(h); return { dispose: () => undefined }; },
            registerTreeDataProvider: (id: string, p: unknown) => { calls.push({ name: 'window.registerTreeDataProvider', args: [id, p] }); return { dispose: () => undefined }; },
            registerWebviewViewProvider: (id: string, p: { resolveWebviewView(view: unknown, ctx: unknown, token: unknown): unknown }, options?: unknown) => {
                calls.push({ name: 'window.registerWebviewViewProvider', args: [id, p, options] });
                viewProviders.set(id, p);
                return { dispose: () => { viewProviders.delete(id); } };
            },
            showInformationMessage: async (msg: string, ...items: string[]): Promise<string | undefined> => { calls.push({ name: 'window.showInformationMessage', args: [msg, ...items] }); return opts.pick; },
            showWarningMessage: async (msg: string): Promise<undefined> => { calls.push({ name: 'window.showWarningMessage', args: [msg] }); return undefined; },
            showErrorMessage: async (msg: string): Promise<undefined> => { calls.push({ name: 'window.showErrorMessage', args: [msg] }); return undefined; },
            showSaveDialog: async (o: unknown): Promise<Uri | undefined> => { calls.push({ name: 'window.showSaveDialog', args: [o] }); return opts.saveTarget ? Uri.file(opts.saveTarget) : undefined; },
            showOpenDialog: async (o: unknown): Promise<Uri[] | undefined> => { calls.push({ name: 'window.showOpenDialog', args: [o] }); return opts.openFolder ? [Uri.file(opts.openFolder)] : undefined; },
            createOutputChannel: (name: string) => {
                calls.push({ name: 'window.createOutputChannel', args: [name] });
                return { appendLine: (l: string) => { calls.push({ name: 'output.appendLine', args: [l] }); }, dispose: () => undefined };
            },
            showTextDocument: async (d: unknown, o?: unknown): Promise<unknown> => { calls.push({ name: 'window.showTextDocument', args: [d, o] }); return {}; },
            createStatusBarItem: (id: string, alignment: number, priority?: number) => {
                calls.push({ name: 'window.createStatusBarItem', args: [id, alignment, priority] });
                const item = {
                    id, alignment, priority, text: '', shown: false, disposed: false,
                    name: undefined as string | undefined, tooltip: undefined as string | undefined, command: undefined as string | undefined,
                    backgroundColor: undefined as { id: string } | undefined,
                    show: () => { item.shown = true; },
                    hide: () => { item.shown = false; },
                    dispose: () => { item.disposed = true; item.shown = false; },
                };
                statusItems.push(item);
                return item;
            },
            withProgress: async <R>(options: { location: unknown; title?: string; cancellable?: boolean }, task: (p: { report(v: { increment?: number; message?: string }): void }, t: { readonly isCancellationRequested: boolean }) => Promise<R>): Promise<R> => {
                calls.push({ name: 'window.withProgress', args: [options] });
                const run = { options, reports: [] as { increment?: number; message?: string }[] };
                progressRuns.push(run);
                const token = { get isCancellationRequested(): boolean { return opts.cancelAfterReports !== undefined && run.reports.length >= opts.cancelAfterReports; } };
                return task({ report: (v) => { run.reports.push(v); } }, token);
            },
            onDidChangeWindowState: (l: (s: { focused: boolean }) => void) => {
                windowStateListeners.push(l);
                return { dispose: () => { const i = windowStateListeners.indexOf(l); if (i >= 0) { windowStateListeners.splice(i, 1); } } };
            },
            createWebviewPanel: (viewType: string, title: string, column: number, options: unknown) => {
                calls.push({ name: 'window.createWebviewPanel', args: [viewType, title, column, options] });
                const p = { html: '', disposeHandlers: [] as (() => void)[], revealed: 0, messageHandlers: [] as ((m: unknown) => void)[], posted: [] as unknown[], options };
                panels.push(p);
                return {
                    webview: {
                        get html() { return p.html; }, set html(v: string) { p.html = v; },
                        onDidReceiveMessage: (h: (m: unknown) => void) => { p.messageHandlers.push(h); return { dispose: () => undefined }; },
                        postMessage: async (m: unknown): Promise<boolean> => { p.posted.push(m); return true; },
                        cspSource: 'vscode-webview://mock',
                    },
                    reveal: () => { p.revealed += 1; },
                    onDidDispose: (h: () => void) => { p.disposeHandlers.push(h); return { dispose: () => undefined }; },
                    dispose: () => { for (const h of p.disposeHandlers) { h(); } },
                };
            },
        },
        workspace: {
            workspaceFolders: undefined as unknown,
            getConfiguration: (section: string) => ({
                get: <T>(key: string, def: T): T => {
                    const v = opts.config?.[`${section}.${key}`];
                    return (v === undefined ? def : v) as T;
                },
            }),
            onDidChangeConfiguration: (l: (e: { affectsConfiguration(s: string): boolean }) => void) => {
                configListeners.push(l);
                return { dispose: () => { const i = configListeners.indexOf(l); if (i >= 0) { configListeners.splice(i, 1); } } };
            },
            registerTextDocumentContentProvider: (scheme: string, p: unknown) => { calls.push({ name: 'workspace.registerTextDocumentContentProvider', args: [scheme, p] }); return { dispose: () => undefined }; },
            openTextDocument: async (u: Uri): Promise<unknown> => { calls.push({ name: 'workspace.openTextDocument', args: [u.toString()] }); return { uri: u }; },
        },
        languages: {
            setTextDocumentLanguage: async (d: unknown, lang: string): Promise<unknown> => { calls.push({ name: 'languages.setTextDocumentLanguage', args: [lang] }); return d; },
        },
    };
    return api;
}

export function createMemento(): { get<T>(k: string): T | undefined; update(k: string, v: unknown): Promise<void>; keys(): readonly string[]; map: Map<string, unknown> } {
    const map = new Map<string, unknown>();
    return {
        map,
        get: <T>(k: string): T | undefined => map.get(k) as T | undefined,
        update: async (k: string, v: unknown): Promise<void> => { map.set(k, v); },
        keys: () => [...map.keys()],
    };
}

