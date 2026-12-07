/**
 * The dashboard page (LD-1): the shell (header, status, tab bar), the seven tabs and their figures, routing of the
 * extension's messages, and the saved view state (tab, AI sub-tab, filters, list filter, open chat). Bundled by
 * scripts/build.mjs and inlined with a nonce.
 */
import { parseMarkdown } from '../render/md-blocks';
import { periodOfSetting, TABS, type Boot, type HostMessage, type Tab, type UsageView, type WebviewMessage } from '../vscode/chats-protocol';
import { formatBytes } from '../vscode/dashboard';
import { renderCalendar, renderHeatmap } from './activity';
import { createStats } from './charts';
import { renderFilesTouched } from './files';
import { renderHome } from './home';
import { renderLimits } from './limits';
import { createList, NO_FILTER, type Filter } from './list';
import { el, renderBlocks } from './md-dom';
import { createReader } from './reader';
import { ALL, AI_SUBS, migrateSavedTab, renderShell, type AiSub, type Filters } from './shell';
import { renderActivity, renderModels, renderProjects, renderTiles, renderTokensByAssistant, renderTools, renderTopChats } from './usage';

export interface VsApi {
    postMessage(m: WebviewMessage): void;
    getState(): unknown;
    setState(s: unknown): void;
}

export interface SavedState { tab?: string; sub?: AiSub; filter?: Filter; openId?: string; filters?: Filters }

export interface App {
    handle(m: HostMessage): void;
    show(tab: Tab): void;
    readonly tab: Tab;
}

/** The tabs that show the usage figures: the first one shown asks for them. */
const USAGE_TABS: readonly Tab[] = ['home', 'activity', 'ai', 'projects', 'limits'];
const n = (x: number): string => Math.round(x).toLocaleString('en-US');

export function start(doc: Document, win: Pick<Window, 'addEventListener'>, vscode: VsApi, boot: Boot, now: () => number = Date.now): App {
    const saved = (vscode.getState() ?? {}) as SavedState;
    const state: SavedState = {
        tab: saved.tab, sub: AI_SUBS.includes(saved.sub as AiSub) ? saved.sub : 'overview', filter: saved.filter ?? NO_FILTER, openId: saved.openId,
        filters: saved.filters ?? { period: periodOfSetting(boot.days), assistant: 'all', project: ALL },
    };
    const save = (): void => vscode.setState(state);
    const post = (m: WebviewMessage): void => vscode.postMessage(m);

    const app = doc.getElementById('app') ?? doc.body;
    app.textContent = '';
    const shell = renderShell(doc, {
        filters: state.filters as Filters,
        onTab: (t) => show(t),
        onSub: (s) => { state.sub = s; save(); },
        onFilters: (f) => { state.filters = f; save(); requestUsage(); },
        onRefresh: () => post({ command: 'refresh' }),
    });
    app.appendChild(shell.el);
    const pane = (t: Tab): HTMLElement => shell.panes.get(t) as HTMLElement;
    const sub = (s: AiSub): HTMLElement => shell.aiPanes.get(s) as HTMLElement;

    // Status slot: scan progress, the "Updated … · cache …" line, Rebuild, and the last export or save.
    const progressLine = el(doc, 'span', 'progress');
    const updated = el(doc, 'span', 'updated');
    const rebuild = el(doc, 'button', 'link-button', 'Rebuild');
    rebuild.type = 'button';
    rebuild.title = 'Delete the usage cache and read every chat again';
    rebuild.addEventListener('click', () => requestUsage(true));
    const notice = el(doc, 'span', 'notice');
    for (const x of [progressLine, updated, rebuild, notice]) { shell.status.appendChild(x); }

    // Chats: the list and the reader, as in 0.3.0.
    const chatsPane = pane('chats');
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

    const stats = createStats(doc, (id) => { show('chats'); open(id); });
    // The chats figures (storage, largest chats) arrive on their own: they are shown even before the usage figures.
    sub('overview').appendChild(stats.el);
    for (const t of USAGE_TABS) { pane(t).appendChild(el(doc, 'p', 'note loading', 'Loading…')); }
    const wherePane = pane('where');
    wherePane.appendChild(el(doc, 'p', 'note', 'Loading…'));

    /** Replaces a pane's figures (the AI pane keeps its sub-tab bar). */
    const fill = (target: HTMLElement, ...nodes: (HTMLElement | undefined)[]): void => {
        target.textContent = '';
        for (const x of nodes) { if (x) { target.appendChild(x); } }
    };
    const grid = (a: HTMLElement, b?: HTMLElement): HTMLElement => { const g = el(doc, 'div', 'grid2'); g.appendChild(a); if (b) { g.appendChild(b); } return g; };

    function renderView(v: UsageView, partial: boolean): void {
        const t = now();
        for (const x of USAGE_TABS) { pane(x).querySelector(':scope > .loading')?.remove(); }
        fill(pane('home'), renderHome(doc, v, post, t));
        const activityHead = el(doc, 'div', 'activity');
        activityHead.appendChild(renderActivity(doc, v.perDay));
        activityHead.appendChild(renderHeatmap(doc, v.heatmap));
        activityHead.appendChild(renderCalendar(doc, v.calendar, v.streak));
        fill(pane('activity'), activityHead);
        const cov = v.coverage.length ? el(doc, 'ul', 'coverage') : undefined;
        for (const line of v.coverage) { cov?.appendChild(el(doc, 'li', undefined, line)); }
        fill(sub('overview'), renderTiles(doc, v), cov, renderTokensByAssistant(doc, v.byAssistant), stats.el);
        fill(sub('models'), renderModels(doc, v.models));
        fill(sub('tools'), renderTools(doc, v.tools));
        fill(sub('top'), renderTopChats(doc, v, post));
        fill(sub('files'), renderFilesTouched(doc, v.topFiles, post));
        fill(pane('projects'), renderProjects(doc, v.projects, post, v.projectSpark));
        fill(pane('limits'), renderLimits(doc, v, post, t));
        shell.setProjects(v.projectNames ?? []);
        if (!partial) { progressLine.textContent = ''; progressLine.hidden = true; }
        const at = new Date(v.updatedAt);
        const notes = [`Updated ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, `${n(v.chats)} ${v.chats === 1 ? 'chat' : 'chats'} with usage`];
        if (v.cacheBytes !== null) { notes.push(`cache ${formatBytes(v.cacheBytes)}`); }
        if (v.cacheNote === 'rebuilt') { notes.push('Rebuilt the usage cache'); }
        if (v.cacheNote === 'upgraded') { notes.push('Usage cache upgraded'); }
        if (v.cacheNote === 'not-cached') { notes.push('Not cached: the next open reads every chat again'); }
        if (v.cacheNote === 'off') { notes.push('Cache off (setting axyomeLite.usage.cache)'); }
        updated.textContent = partial ? '' : notes.join(' · ');
    }

    function requestUsage(rb?: boolean): void {
        const f = shell.filters;
        post({
            command: 'usage', period: f.period,
            ...(f.assistant === 'all' ? {} : { assistants: [f.assistant] }),
            ...(f.project !== ALL ? { project: f.project } : {}),
            ...(rb ? { rebuild: true } : {}),
        });
    }

    const asked = new Set<string>();
    let current: Tab = 'home';
    function show(tab: Tab): void {
        current = tab;
        shell.show(tab);
        state.tab = tab;
        save();
        if (USAGE_TABS.includes(tab) && !asked.has('usage')) { asked.add('usage'); requestUsage(); }
        if (tab === 'ai' && !asked.has('stats')) { asked.add('stats'); post({ command: 'stats', days: 30 }); }
        if (tab === 'where' && !asked.has('where')) { asked.add('where'); post({ command: 'where' }); }
    }
    shell.showSub(state.sub ?? 'overview');

    // Elements outside the tab bar that switch tab ("Where did Axyome Lite look?").
    app.addEventListener('click', (ev) => {
        const target = (ev.target as Element | null)?.closest?.('[data-tab]') as HTMLElement | null;
        if (!target || target.closest('.tabs')) { return; }
        const tab = target.dataset.tab as Tab | undefined;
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
            case 'show':
                show(m.tab);
                if (m.filter !== undefined) { list.setFilter({ ...list.getFilter(), text: m.filter, assistant: 'all' }); state.filter = list.getFilter(); save(); }
                if (m.openId) { open(m.openId); }
                break;
            case 'usage': renderView(m.usage, m.partial); break;
            case 'usageProgress':
                progressLine.hidden = m.done >= m.total;
                progressLine.textContent = m.done >= m.total ? '' : `Reading ${n(m.done)} of ${n(m.total)} chats (${n(m.fromCache)} from cache)`;
                break;
            case 'exported': notice.textContent = `Exported ${m.count} ${m.count === 1 ? 'chat' : 'chats'} to ${m.folder}.`; break;
            case 'saved': notice.textContent = m.what === 'card' ? 'Card saved.' : 'Report saved.'; break;
        }
    };
    win.addEventListener('message', (ev) => handle((ev as MessageEvent).data as HostMessage));

    // A panel opened to a chat shows Chats; otherwise a page reloaded by VS Code keeps the tab it was left on.
    show(saved.tab !== undefined && !boot.openId ? migrateSavedTab(saved.tab) : boot.tab);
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
