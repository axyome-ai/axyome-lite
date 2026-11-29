/**
 * The Chats panel page: three tabs (Chats, Stats, Where), routing of the extension's messages, and the saved view
 * state (tab, filter, open chat). Bundled by scripts/build.mjs and inlined with a nonce.
 */
import { parseMarkdown } from '../render/md-blocks';
import { TABS, type Boot, type HostMessage, type Tab, type WebviewMessage } from '../vscode/chats-protocol';
import { createStats } from './charts';
import { createList, NO_FILTER, type Filter } from './list';
import { el, renderBlocks } from './md-dom';
import { createReader } from './reader';

export interface VsApi {
    postMessage(m: WebviewMessage): void;
    getState(): unknown;
    setState(s: unknown): void;
}

export interface SavedState { tab?: Tab; filter?: Filter; openId?: string }

const TAB_LABEL: Record<Tab, string> = { chats: 'Chats', stats: 'Stats', where: 'Where are my chats?' };

export interface App {
    handle(m: HostMessage): void;
    show(tab: Tab): void;
    readonly tab: Tab;
}

export function start(doc: Document, win: Pick<Window, 'addEventListener'>, vscode: VsApi, boot: Boot, now: () => number = Date.now): App {
    const saved = (vscode.getState() ?? {}) as SavedState;
    const state: SavedState = { tab: saved.tab, filter: saved.filter ?? NO_FILTER, openId: saved.openId };
    const save = (): void => vscode.setState(state);
    const post = (m: WebviewMessage): void => vscode.postMessage(m);

    const app = doc.getElementById('app') ?? doc.body;
    app.textContent = '';
    const tabsBar = el(doc, 'div', 'tabs');
    tabsBar.setAttribute('role', 'tablist');
    const panes = new Map<Tab, HTMLElement>();
    const tabButtons = new Map<Tab, HTMLButtonElement>();
    for (const t of TABS) {
        const b = el(doc, 'button', 'tab', TAB_LABEL[t]);
        b.type = 'button';
        b.dataset.tab = t;
        b.setAttribute('role', 'tab');
        tabButtons.set(t, b);
        tabsBar.appendChild(b);
        const refresh = t === 'chats' ? (() => { const r = el(doc, 'button', 'refresh', '↻'); r.type = 'button'; r.title = 'Refresh the list'; r.addEventListener('click', () => post({ command: 'refresh' })); return r; })() : undefined;
        if (refresh) { tabsBar.appendChild(refresh); }
    }
    app.appendChild(tabsBar);

    const chatsPane = el(doc, 'div', 'pane pane-chats');
    const reader = createReader(doc, post, () => { chatsPane.classList.remove('reading'); state.openId = undefined; save(); });
    const open = (id: string): void => {
        list.select(id);
        reader.loading(id);
        chatsPane.classList.add('reading');
        state.openId = id;
        save();
        post({ command: 'open', id, fromTurn: 0 });
    };
    const list = createList(doc, boot.sessions, state.filter ?? NO_FILTER, { now, onOpen: open, onFilter: (f) => { state.filter = f; save(); } });
    chatsPane.appendChild(list.el);
    chatsPane.appendChild(reader.el);
    panes.set('chats', chatsPane);

    const statsPane = el(doc, 'div', 'pane pane-stats');
    const stats = createStats(doc, post, (id) => { show('chats'); open(id); }, boot.days);
    statsPane.appendChild(stats.el);
    panes.set('stats', statsPane);

    const wherePane = el(doc, 'div', 'pane pane-where');
    wherePane.appendChild(el(doc, 'p', 'note', 'Loading…'));
    panes.set('where', wherePane);
    for (const p of panes.values()) { app.appendChild(p); }

    const asked = new Set<Tab>();
    let current: Tab = 'chats';
    function show(tab: Tab): void {
        current = tab;
        for (const [t, p] of panes) { p.hidden = t !== tab; }
        for (const [t, b] of tabButtons) { b.classList.toggle('on', t === tab); b.setAttribute('aria-selected', String(t === tab)); }
        state.tab = tab;
        save();
        if (!asked.has(tab)) {
            asked.add(tab);
            if (tab === 'stats') { post({ command: 'stats', days: stats.days }); }
            if (tab === 'where') { post({ command: 'where' }); }
        }
    }

    // One delegated listener for every element that switches tab (the tab bar and "Where did Axyome Lite look?").
    app.addEventListener('click', (ev) => {
        const t = (ev.target as Element | null)?.closest?.('[data-tab]') as HTMLElement | null;
        const tab = t?.dataset.tab as Tab | undefined;
        if (tab && TABS.includes(tab)) { show(tab); }
    });
    doc.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Escape' && chatsPane.classList.contains('reading')) { chatsPane.classList.remove('reading'); }
    });

    const handle = (m: HostMessage): void => {
        switch (m.type) {
            case 'titles': list.onTitles(m.titles, m.projects); break;
            case 'chat': if (m.id === state.openId) { reader.render(m); } break;
            case 'chatError': if (m.id === state.openId) { reader.error(m.id, m.message); } break;
            case 'stats': stats.render(m.stats); break;
            case 'where': wherePane.textContent = ''; wherePane.appendChild(renderBlocks(doc, parseMarkdown(m.markdown))); break;
            case 'sessions': list.setSessions(m.sessions); break;
            case 'show': show(m.tab); if (m.openId) { open(m.openId); } break;
        }
    };
    win.addEventListener('message', (ev) => handle((ev as MessageEvent).data as HostMessage));

    // A panel opened by a command names its tab; a panel VS Code reloads keeps the tab the user left it on.
    show(saved.tab && !boot.openId && boot.tab === 'chats' ? saved.tab : boot.tab);
    const restore = boot.openId ?? state.openId;
    if (restore) { list.select(restore); reader.loading(restore); chatsPane.classList.add('reading'); state.openId = restore; save(); }
    post({ command: 'ready', restoredId: restore });
    return { handle, show, get tab() { return current; } };
}

declare const acquireVsCodeApi: (() => VsApi) | undefined;

if (typeof acquireVsCodeApi === 'function' && typeof document !== 'undefined') {
    const bootEl = document.getElementById('boot');
    start(document, window, acquireVsCodeApi(), JSON.parse(bootEl?.textContent ?? '{}') as Boot);
}
