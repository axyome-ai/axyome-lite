/** SV-T3…SV-T6: the dashboard docked in Lite's sidebar (a webview view), its show queue and a page reloaded by VS Code. */
import * as path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { activate } from '../src/extension';
import type { Discovery } from '../src/locate';
import type { SessionRef } from '../src/model';
import type { UsageScan } from '../src/usage/worker';
import { ChatsPanel, type PanelDeps, type UsageSource } from '../src/vscode/chats-panel';
import type { Boot, HostMessage } from '../src/vscode/chats-protocol';
import { DASHBOARD_VIEW, DASHBOARD_WEBVIEW_OPTIONS, DashboardViewProvider } from '../src/vscode/dashboard-view';
import { ConversationDocumentProvider } from '../src/vscode/preview';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { makeTmpHome, tmpDir } from './helpers';

const FIXTURE = path.join(__dirname, 'fixtures', 'claude-session.jsonl');
const SESSIONS: SessionRef[] = [
    { assistant: 'claude', id: 'claude:one', file: FIXTURE, project: 'demo', size: 2000, mtimeMs: 3000 },
    { assistant: 'codex', id: 'codex:two', file: '/x/two.jsonl', size: 10, mtimeMs: 2000, title: 'Indexed' },
];

type Mock = ReturnType<typeof createVscodeMock>;
type View = Mock['panels'][number];

const posted = (v: View): HostMessage[] => v.posted as HostMessage[];
const shows = (v: View): HostMessage[] => posted(v).filter((x) => x.type === 'show');
const bootOf = (html: string): Boot => {
    const i = html.indexOf('id="boot">') + 10;
    return JSON.parse(html.slice(i, html.indexOf('</script>', i))) as Boot;
};
/** What the page does: post a message to the host, then let the host's handler run. */
async function fromPage(v: View, msg: unknown): Promise<void> {
    for (const h of v.messageHandlers) { h(msg); }
    await new Promise((r) => setTimeout(r, 10));
}

/** A usage scan that only counts its calls. */
function recordingUsage(): UsageSource & { calls: number } {
    const scan: UsageScan = { files: [], read: 0, fromCache: 0, savedAt: 1, aborted: false };
    return {
        calls: 0,
        async summaries(_refs, onProgress) { this.calls += 1; onProgress?.({ done: 0, total: 0, fromCache: 0 }, []); return scan; },
        rebuild() { /* nothing cached here */ },
        abort() { /* nothing running */ },
    };
}

function setup(opts: { usage?: UsageSource; discoveries?: Discovery[] } = {}): { m: Mock; deps: PanelDeps } {
    const m = createVscodeMock();
    const first: Discovery = { roots: [{ assistant: 'claude', path: tmpDir('lite-store-'), exists: true, files: 1, bytes: 1 }], sessions: SESSIONS, editorDirs: [], claudeSubagents: [] };
    const queue = [...(opts.discoveries ?? [])];
    const deps: PanelDeps = {
        actions: { api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => first },
        refresh: async () => queue.shift() ?? first,
        titleOf: (r) => `T ${r.id}`,
        labelOf: (r) => ({ title: `T ${r.id}` }),
        read: async (r) => ({ assistant: r.assistant, id: r.id, title: 'A chat', file: r.file, turns: [{ role: 'user', text: 'hi' }] }),
        usage: opts.usage,
        cleanup: () => ({ days: 30, fromSetting: false }),
        cacheBytes: () => null,
    };
    m.window.registerWebviewViewProvider(DASHBOARD_VIEW, new DashboardViewProvider(deps));
    return { m, deps };
}

afterEach(() => { ChatsPanel.current = undefined; ChatsPanel.pending = undefined; });

describe('DashboardViewProvider', () => {
    it('SV-T3 resolveWebviewView: least-privilege options, the nonce CSP, and a page message reaches the handler', async () => {
        const { m } = setup();
        await m.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
        const v = m.panels[0];
        expect(v.viewType).toBe('axyomeLite.dashboard');
        expect(v.options).toEqual({ enableScripts: true, enableCommandUris: false, localResourceRoots: [] });
        expect(DASHBOARD_WEBVIEW_OPTIONS.localResourceRoots).toHaveLength(0);
        const nonce = v.html.match(/script-src 'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
        expect(nonce).toBeTruthy();
        expect(v.html).toContain(`default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';`);
        expect(v.html).toContain(`<script nonce="${nonce}">`);
        expect(bootOf(v.html).tab).toBe('home'); // resolved by VS Code (the user clicked the icon): Home
        expect(ChatsPanel.current).toBeDefined();
        expect(v.messageHandlers).toHaveLength(1);
        await fromPage(v, { command: 'where' });
        expect(posted(v).some((x) => x.type === 'where')).toBe(true);
        // The view disposed (the user removed it from the sidebar): the handler stops and the next show resolves anew.
        const firstPanel = ChatsPanel.current;
        for (const h of v.disposeHandlers) { h(); }
        expect(ChatsPanel.current).toBeUndefined();
        expect(firstPanel?.isDisposed).toBe(true);
    });
});

describe('the show queue', () => {
    it('SV-T4 openDashboard: focus, the page built on Home, and "show home" delivered on ready exactly once; a hidden view gets it on its next ready', async () => {
        const h = makeTmpHome();
        const saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
        process.env.HOME = h.home;
        delete process.env.CODEX_HOME;
        try {
            const m = createVscodeMock();
            activate({ subscriptions: [], globalState: createMemento() } as unknown as vscodeTypes.ExtensionContext, m as unknown as typeof vscodeTypes);
            await m.commands.executeCommand('axyomeLite.openDashboard');
            const focus = () => m.calls.filter((x) => x.name === 'commands.executeCommand' && x.args[0] === 'axyomeLite.dashboard.focus').length;
            expect(focus()).toBe(1);
            const v = m.panels[0];
            expect(bootOf(v.html).tab).toBe('home');
            expect(shows(v)).toHaveLength(0); // nothing posted before the page is ready
            await fromPage(v, { command: 'ready' });
            expect(shows(v)).toEqual([{ type: 'show', tab: 'home' }]);
            await fromPage(v, { command: 'ready' });
            expect(shows(v)).toHaveLength(1); // exactly once

            // Hidden (another sidebar shown): the show waits for the reloaded page.
            m.hideView(DASHBOARD_VIEW);
            await m.commands.executeCommand('axyomeLite.showDashboard');
            expect(focus()).toBe(2);
            expect(v.reloads).toBe(1);
            expect(shows(v)).toHaveLength(1);
            await fromPage(v, { command: 'ready' });
            expect(shows(v)).toHaveLength(2);
            expect(shows(v).at(-1)).toEqual({ type: 'show', tab: 'home' });
            expect(m.panels).toHaveLength(1);
        } finally {
            for (const [k, val] of Object.entries(saved)) { if (val === undefined) { delete process.env[k]; } else { process.env[k] = val; } }
        }
    });

    it('SV-T5 openConversation: focus, the chat opened in the Chats tab; on a visible view, show with tab chats and the openId', async () => {
        // The command, through activate: it focuses the view and builds the page on the chat.
        const m0 = createVscodeMock();
        activate({ subscriptions: [], globalState: createMemento() } as unknown as vscodeTypes.ExtensionContext, m0 as unknown as typeof vscodeTypes);
        const node = { kind: 'conversation', ref: { assistant: 'claude', id: 'claude:fx', file: FIXTURE, size: 1, mtimeMs: 1 } };
        await m0.commands.executeCommand('axyomeLite.openConversation', node);
        expect(m0.calls.some((x) => x.name === 'commands.executeCommand' && x.args[0] === 'axyomeLite.dashboard.focus')).toBe(true);
        expect(bootOf(m0.panels[0].html)).toMatchObject({ tab: 'chats', openId: 'claude:fx' });
        ChatsPanel.current = undefined;

        // The same path, on a known list: not yet resolved, the page opens the chat itself (no show).
        const { m, deps } = setup();
        await ChatsPanel.show(deps, 'chats', 'codex:two');
        const v = m.panels[0];
        expect(bootOf(v.html)).toMatchObject({ tab: 'chats', openId: 'codex:two' });
        await fromPage(v, { command: 'ready', restoredId: 'codex:two' });
        expect(shows(v)).toHaveLength(0);
        // Visible: show at once.
        await ChatsPanel.show(deps, 'chats', 'claude:one');
        expect(shows(v)).toEqual([{ type: 'show', tab: 'chats', openId: 'claude:one' }]);
        // Hidden: the reloaded page gets the show on ready, and its own saved chat (a real one) is not opened over it.
        m.hideView(DASHBOARD_VIEW);
        await ChatsPanel.show(deps, 'chats', 'claude:one');
        expect(shows(v)).toHaveLength(1);
        const before = posted(v).length;
        await fromPage(v, { command: 'ready', restoredId: 'codex:two' });
        expect(shows(v).at(-1)).toEqual({ type: 'show', tab: 'chats', openId: 'claude:one' });
        expect(posted(v).slice(before).some((x) => x.type === 'chat' || x.type === 'chatError')).toBe(false);
        // Without a queued show, the same ready opens the saved chat (the control for the line above).
        m.hideView(DASHBOARD_VIEW);
        await m.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
        const mark = posted(v).length;
        await fromPage(v, { command: 'ready', restoredId: 'codex:two' });
        expect(posted(v).slice(mark).some((x) => x.type === 'chat' || x.type === 'chatError')).toBe(true);
    });

    it('SV-T6 a page reloaded after being hidden: no new scan; it gets the new list after a refresh, and its figures again', async () => {
        const usage = recordingUsage();
        const later: Discovery = { roots: [], sessions: [SESSIONS[1]], editorDirs: [], claudeSubagents: [] };
        const { m, deps } = setup({ usage, discoveries: [later] });
        await ChatsPanel.show(deps, 'activity');
        const v = m.panels[0];
        await fromPage(v, { command: 'ready' });
        await fromPage(v, { command: 'usage', period: 30 });
        expect(usage.calls).toBe(1);
        expect(posted(v).filter((x) => x.type === 'sessions')).toHaveLength(0); // the boot list is current

        // Hidden, then shown again: VS Code reloads the page, which posts ready and asks for its figures again.
        m.hideView(DASHBOARD_VIEW);
        await m.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
        const before = posted(v).length;
        await fromPage(v, { command: 'ready' });
        await fromPage(v, { command: 'usage', period: 30 });
        expect(usage.calls).toBe(1);
        const again = posted(v).slice(before);
        expect(again.some((x) => x.type === 'titles')).toBe(true);
        expect(again.filter((x) => x.type === 'usage').at(-1)).toMatchObject({ type: 'usage', partial: false });

        // The Refresh button of the view: a new list. A page reloaded later gets it, not its stale boot list.
        await ChatsPanel.current!.handle({ command: 'refresh' });
        m.hideView(DASHBOARD_VIEW);
        await m.commands.executeCommand(`${DASHBOARD_VIEW}.focus`);
        const mark = posted(v).length;
        await fromPage(v, { command: 'ready' });
        const lists = posted(v).slice(mark).filter((x) => x.type === 'sessions') as Extract<HostMessage, { type: 'sessions' }>[];
        expect(lists).toHaveLength(1);
        expect(lists[0].sessions.map((s) => s.id)).toEqual(['codex:two']);
    });
});
