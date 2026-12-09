/**
 * The dashboard shell (LD-1), laid out like Axyome XM's: a header (name, period, assistant and project selects,
 * refresh), a one-line status slot, the tab bar Home · Chats · Activity · AI · Projects · Limits · Where, and the AI
 * sub-tabs Overview · Models · Tools · Top chats · Files. DOM only; every name is set as text.
 * Arrow keys, Home and End move along a tab bar; the selected tab has aria-selected="true".
 */
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import type { Period } from '../usage/aggregate';
import { tabOf, TAB_LABEL, TABS, USAGE_PERIODS, type Tab } from '../vscode/chats-protocol';
import { el } from './md-dom';

export type AiSub = 'overview' | 'models' | 'tools' | 'top' | 'files';
export const AI_SUBS: readonly AiSub[] = ['overview', 'models', 'tools', 'top', 'files'];
export const AI_SUB_LABEL: Record<AiSub, string> = { overview: 'Overview', models: 'Models', tools: 'Tools', top: 'Top chats', files: 'Files' };
export const PERIOD_LABEL: Record<string, string> = { today: 'Today', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', all: 'All time' };
/** The project select's value for "All projects". */
export const ALL = '';

/** A tab from a saved state: 0.3.0's `stats` is `ai`; unknown values are `home` (DW-8). */
export function migrateSavedTab(v: unknown): Tab {
    return tabOf(v);
}

export interface Filters { period: Period; assistant: Assistant | 'all'; project: string }

export interface Shell {
    readonly el: HTMLElement;
    readonly panes: ReadonlyMap<Tab, HTMLElement>;
    readonly aiPanes: ReadonlyMap<AiSub, HTMLElement>;
    readonly status: HTMLElement;
    readonly filters: Filters;
    readonly tab: Tab;
    readonly sub: AiSub;
    show(tab: Tab): void;
    showSub(sub: AiSub): void;
    setProjects(names: readonly string[]): void;
}

export interface ShellOptions {
    filters: Filters;
    onTab(tab: Tab): void;
    onSub?(sub: AiSub): void;
    onFilters(f: Filters): void;
    onRefresh(): void;
    /** Lite's version for the header and the footer (VR-1, VH-1); absent from an older host. */
    version?: string;
    /** Opens a public link (the footer's); the host opens http(s) links only. */
    onLink?(url: string): void;
}

/** VR-1: the footer's public links (the open-source repository). */
export const FOOTER_LINKS: readonly (readonly [string, string])[] = [
    ["What's new", 'https://github.com/axyome-ai/axyome-lite/blob/main/CHANGELOG.md'],
    ['★ GitHub', 'https://github.com/axyome-ai/axyome-lite'],
    ['Report a problem', 'https://github.com/axyome-ai/axyome-lite/issues/new/choose'],
];

/** "Axyome Lite 0.4.2 · What's new · ★ GitHub · Report a problem", under every tab. */
function footer(doc: Document, version: string | undefined, onLink: ((url: string) => void) | undefined): HTMLElement {
    const f = el(doc, 'footer', 'lite-footer');
    f.appendChild(el(doc, 'span', 'footer-version', version ? `Axyome Lite ${version}` : 'Axyome Lite'));
    for (const [label, url] of FOOTER_LINKS) {
        f.appendChild(el(doc, 'span', 'footer-sep', '·'));
        const b = el(doc, 'button', 'link-button footer-link', label);
        b.type = 'button';
        b.title = url;
        b.dataset.url = url;
        b.addEventListener('click', () => onLink?.(url));
        f.appendChild(b);
    }
    return f;
}

/** A role="tablist" whose buttons move with arrow keys; `pick` is called with the chosen id. */
function tabBar<T extends string>(doc: Document, ids: readonly T[], label: (t: T) => string, cls: string, aria: string, pick: (t: T) => void): { el: HTMLElement; buttons: Map<T, HTMLButtonElement> } {
    const bar = el(doc, 'div', cls);
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', aria);
    const buttons = new Map<T, HTMLButtonElement>();
    ids.forEach((t, i) => {
        const b = el(doc, 'button', 'tab', label(t));
        b.type = 'button';
        b.id = `${cls}-${t}`;
        b.setAttribute('role', 'tab');
        b.dataset[cls === 'tabs' ? 'tab' : 'sub'] = t;
        b.addEventListener('click', () => pick(t));
        b.addEventListener('keydown', (ev) => {
            const k = (ev as KeyboardEvent).key;
            const j = k === 'ArrowRight' ? (i + 1) % ids.length : k === 'ArrowLeft' ? (i - 1 + ids.length) % ids.length : k === 'Home' ? 0 : k === 'End' ? ids.length - 1 : -1;
            if (j < 0) { return; }
            ev.preventDefault();
            pick(ids[j]);
            buttons.get(ids[j])?.focus();
        });
        buttons.set(t, b);
        bar.appendChild(b);
    });
    return { el: bar, buttons };
}

function select(doc: Document, label: string, options: [string, string][], value: string, onChange: (v: string) => void): HTMLSelectElement {
    const s = el(doc, 'select', 'hdr-select');
    s.setAttribute('aria-label', label);
    for (const [v, text] of options) {
        const o = el(doc, 'option', undefined, text);
        o.value = v;
        s.appendChild(o);
    }
    s.value = value;
    s.addEventListener('change', () => onChange(s.value));
    return s;
}

export function renderShell(doc: Document, opts: ShellOptions): Shell {
    const filters: Filters = { ...opts.filters };
    const root = el(doc, 'div', 'shell');
    const header = el(doc, 'header', 'hdr');
    // VH-1: the header shows the version (the footer has it too; a narrow sidebar hides this name).
    header.appendChild(el(doc, 'span', 'hdr-name', opts.version ? `Axyome Lite ${opts.version}` : 'Axyome Lite'));
    const controls = el(doc, 'div', 'hdr-controls');
    const changed = (): void => opts.onFilters({ ...filters });
    controls.appendChild(select(doc, 'Period', USAGE_PERIODS.map((p) => [String(p), PERIOD_LABEL[String(p)]]), String(filters.period), (v) => {
        filters.period = (v === 'today' || v === 'all' ? v : Number(v)) as Period;
        changed();
    }));
    controls.appendChild(select(doc, 'Assistant', [['all', 'All assistants'], ...ASSISTANTS.map((a): [string, string] => [a, ASSISTANT_LABEL[a]])], filters.assistant, (v) => {
        filters.assistant = v === 'all' ? 'all' : v as Assistant;
        changed();
    }));
    const projectSel = select(doc, 'Project', [[ALL, 'All projects']], filters.project, (v) => { filters.project = v; changed(); });
    controls.appendChild(projectSel);
    const refresh = el(doc, 'button', 'refresh', '↻');
    refresh.type = 'button';
    refresh.title = 'Refresh: look for new chats';
    refresh.setAttribute('aria-label', 'Refresh');
    refresh.addEventListener('click', () => opts.onRefresh());
    controls.appendChild(refresh);
    header.appendChild(controls);
    root.appendChild(header);
    const status = el(doc, 'div', 'status');
    status.setAttribute('role', 'status');
    root.appendChild(status);

    let current: Tab = 'home';
    let sub: AiSub = 'overview';
    const panes = new Map<Tab, HTMLElement>();
    const aiPanes = new Map<AiSub, HTMLElement>();
    const main = tabBar(doc, TABS, (t) => TAB_LABEL[t], 'tabs', 'Dashboard', (t) => { show(t); opts.onTab(t); });
    root.appendChild(main.el);
    for (const t of TABS) {
        const p = el(doc, 'div', `pane pane-${t}`);
        p.setAttribute('role', 'tabpanel');
        p.setAttribute('aria-labelledby', `tabs-${t}`);
        panes.set(t, p);
        root.appendChild(p);
    }
    root.appendChild(footer(doc, opts.version, opts.onLink));
    const subs = tabBar(doc, AI_SUBS, (s) => AI_SUB_LABEL[s], 'subtabs', 'AI', (s) => { showSub(s); opts.onSub?.(s); });
    const ai = panes.get('ai') as HTMLElement;
    ai.appendChild(subs.el);
    for (const s of AI_SUBS) {
        const p = el(doc, 'div', `subpane sub-${s}`);
        p.setAttribute('role', 'tabpanel');
        p.setAttribute('aria-labelledby', `subtabs-${s}`);
        aiPanes.set(s, p);
        ai.appendChild(p);
    }

    function show(tab: Tab): void {
        current = tab;
        for (const [t, p] of panes) { p.hidden = t !== tab; }
        for (const [t, b] of main.buttons) { b.classList.toggle('on', t === tab); b.setAttribute('aria-selected', String(t === tab)); b.tabIndex = t === tab ? 0 : -1; }
    }
    function showSub(s: AiSub): void {
        sub = s;
        for (const [t, p] of aiPanes) { p.hidden = t !== s; }
        for (const [t, b] of subs.buttons) { b.classList.toggle('on', t === s); b.setAttribute('aria-selected', String(t === s)); b.tabIndex = t === s ? 0 : -1; }
    }
    show(current);
    showSub(sub);

    return {
        el: root,
        panes,
        aiPanes,
        status,
        get filters() { return { ...filters }; },
        get tab() { return current; },
        get sub() { return sub; },
        show,
        showSub,
        setProjects(names: readonly string[]): void {
            const keep = filters.project;
            projectSel.textContent = '';
            for (const [v, text] of [[ALL, 'All projects'] as [string, string], ...names.map((x): [string, string] => [x, x])]) {
                const o = el(doc, 'option', undefined, text);
                o.value = v;
                projectSel.appendChild(o);
            }
            projectSel.value = names.includes(keep) ? keep : ALL;
            filters.project = projectSel.value;
        },
    };
}
