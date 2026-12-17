/** X-1…X-7: activation, tree, preview, export and the XM hand-off, with the recording vscode mock. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { COMMANDS, activate } from '../src/extension';
import { ASSISTANT_LABEL, type SessionRef } from '../src/model';
import { ChatsTreeProvider, type ChatNode } from '../src/vscode/chats-tree';
import { ConversationDocumentProvider } from '../src/vscode/preview';
import * as xmHandoffModule from '../src/vscode/xm-handoff';
import { xmHandoff } from '../src/vscode/xm-handoff';
import { exportChat, openPreview } from '../src/vscode/actions';
import { handleWrappedMessage, showWrappedPanel } from '../src/vscode/wrapped-panel';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { discoverAll } from '../src/locate';
import { peekSession, readConversation } from '../src/read';
import { readHead } from '../src/read/line-stream';
import { renderConversationMarkdown } from '../src/render/markdown';
import { ChatsPanel } from '../src/vscode/chats-panel';
import type { Boot, StatsData } from '../src/vscode/chats-protocol';
import { makeTmpHome, tmpDir } from './helpers';

type Api = typeof vscodeTypes;
const asApi = (m: unknown): Api => m as Api;
const ctx = () => ({ subscriptions: [] as { dispose(): void }[], globalState: createMemento() });

const refs: SessionRef[] = [
    { assistant: 'claude', id: 'claude:1', file: '/x/1.jsonl', project: 'p1', size: 10, mtimeMs: 3 },
    { assistant: 'claude', id: 'claude:2', file: '/x/2.jsonl', project: 'p1', size: 10, mtimeMs: 2 },
    { assistant: 'copilot', id: 'copilot:3', file: '/x/3.json', project: 'w', size: 10, mtimeMs: 1 },
];

describe('extension', () => {
    it('X-1 activate registers every command, the view and the preview scheme', () => {
        const m = createVscodeMock();
        const c = ctx();
        activate(c as unknown as vscodeTypes.ExtensionContext, asApi(m));
        expect([...m.commandsRegistered.keys()].sort()).toEqual([...COMMANDS].sort());
        expect(m.calls.some((x) => x.name === 'window.registerWebviewViewProvider' && x.args[0] === 'axyomeLite.dashboard')).toBe(true);
        expect(m.calls.some((x) => x.name === 'workspace.registerTextDocumentContentProvider' && x.args[0] === 'axyome-lite')).toBe(true);
        expect(c.subscriptions.length).toBeGreaterThanOrEqual(10);
    });

    it('SV-T1 the manifest: Lite\'s own activity-bar container with one view, the dashboard, whose title bar opens the Chats tab', () => {
        const root = path.join(__dirname, '..');
        const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
            files: string[];
            contributes: {
                viewsContainers: { activitybar: { id: string; title: string; icon: string }[] };
                views: Record<string, { id: string; name: string; type?: string; visibility?: string }[]>;
                menus: { 'view/title': { command: string; when: string }[] };
            };
        };
        const c = pkg.contributes;
        expect(c.viewsContainers.activitybar).toEqual([{ id: 'axyome-lite', title: `Axyome Lite v${(pkg as unknown as { version: string }).version}`, icon: 'resources/axyome-lite-icon.svg' }]);
        const icon = fs.readFileSync(path.join(root, 'resources', 'axyome-lite-icon.svg'), 'utf8');
        expect(icon).toContain('viewBox="0 0 24 24"');
        expect(icon).toContain('currentColor');
        expect(icon).not.toMatch(/fill="#|stroke="#/); // monochrome: VS Code colours it
        expect(pkg.files).toContain('resources/axyome-lite-icon.svg'); // shipped in the VSIX and the npm package
        expect(Object.keys(c.views)).toEqual(['axyome-lite']);
        expect(c.views['axyome-lite']).toEqual([
            { type: 'webview', id: 'axyomeLite.dashboard', name: 'Dashboard' },
        ]);
        const onDashboard = c.menus['view/title'].filter((x) => x.when === 'view == axyomeLite.dashboard').map((x) => x.command);
        expect(onDashboard).toEqual(['axyomeLite.openChats', 'axyomeLite.refresh', 'axyomeLite.whereAreMyChats']);
    });

    it('SV-T2 activate registers the dashboard view only (no Chats tree view), and opens no editor tab for the dashboard', async () => {
        ChatsPanel.current = undefined;
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        const reg = m.calls.filter((x) => x.name === 'window.registerWebviewViewProvider');
        expect(reg.map((x) => x.args[0])).toEqual(['axyomeLite.dashboard']);
        expect(m.calls.some((x) => x.name === 'window.registerTreeDataProvider')).toBe(false);
        for (const cmd of ['axyomeLite.openDashboard', 'axyomeLite.showDashboard', 'axyomeLite.openChats']) {
            await m.commands.executeCommand(cmd);
        }
        expect(m.calls.some((x) => x.name === 'window.createWebviewPanel')).toBe(false);
        expect(m.calls.filter((x) => x.name === 'commands.executeCommand' && x.args[0] === 'axyomeLite.dashboard.focus')).toHaveLength(3);
        expect(m.panels).toHaveLength(1);
        ChatsPanel.current = undefined;
    });

    it('CH-T1 the manifest: no Chats view, no menu for it, no openChatIn setting; the dashboard\'s title bar opens the Chats tab first', () => {
        const text = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');
        const pkg = JSON.parse(text) as { contributes: { views: Record<string, { id: string }[]>; menus: Record<string, { command: string; when?: string; group?: string }[]>; commands: { command: string; icon?: string }[]; configuration: { properties: Record<string, unknown> } } };
        expect(pkg.contributes.views['axyome-lite'].map((v) => v.id)).toEqual(['axyomeLite.dashboard']);
        expect(text).not.toContain('view == axyomeLite.chats');
        expect(pkg.contributes.configuration.properties['axyomeLite.openChatIn']).toBeUndefined();
        const first = pkg.contributes.menus['view/title'].find((x) => x.when === 'view == axyomeLite.dashboard' && x.group === 'navigation@0');
        expect(first?.command).toBe('axyomeLite.openChats');
        expect(pkg.contributes.commands.find((x) => x.command === 'axyomeLite.openChats')?.icon).toBe('$(comment-discussion)');
    });

    it('ST-T1 the sidebar title carries the version, as Axyome XM: "Axyome Lite v" + package.json version', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version: string; contributes: { viewsContainers: { activitybar: { title: string }[] } } };
        expect(pkg.contributes.viewsContainers.activitybar[0].title).toBe(`Axyome Lite v${pkg.version}`);
    });

    it('CH-T2 the command "Show my chats" opens the dashboard\'s Chats tab and never focuses the hidden list', async () => {
        ChatsPanel.current = undefined;
        ChatsPanel.pending = undefined;
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        await m.commands.executeCommand('axyomeLite.showChats');
        const focused = m.calls.filter((x) => x.name === 'commands.executeCommand').map((x) => x.args[0]);
        expect(focused).toContain('axyomeLite.dashboard.focus');
        expect(focused).not.toContain('axyomeLite.chats.focus');
        const v = m.panels[0];
        const i = v.html.indexOf('id="boot">') + 10;
        expect((JSON.parse(v.html.slice(i, v.html.indexOf('</script>', i))) as Boot).tab).toBe('chats');
        ChatsPanel.current = undefined;
    });

    it('X-2 tree levels: assistants → projects → conversations, with counts', () => {
        const m = createVscodeMock();
        const tree = new ChatsTreeProvider(asApi(m), (r) => ({ title: `T ${r.id}` }));
        tree.setSessions(refs);
        const top = tree.getChildren();
        expect(top.map((n) => (n as Extract<ChatNode, { kind: 'assistant' }>).assistant)).toEqual(['copilot', 'claude']);
        const claude = top.find((n) => n.kind === 'assistant' && n.assistant === 'claude')!;
        expect(tree.getTreeItem(claude).description).toBe('2');
        const projects = tree.getChildren(claude);
        expect(projects).toHaveLength(1);
        const convs = tree.getChildren(projects[0]);
        expect(convs.map((c) => (c as Extract<ChatNode, { kind: 'conversation' }>).ref.id)).toEqual(['claude:1', 'claude:2']);
        expect(tree.getTreeItem(convs[0]).command?.arguments).toEqual(['claude:1']);
    });

    it('X-3 the preview provider returns registered text and never writes', () => {
        const p = new ConversationDocumentProvider();
        const uri = p.put('claude/1.md', '# hello\n');
        expect(uri).toBe('axyome-lite:/claude/1.md');
        expect(p.provideTextDocumentContent({ path: '/claude/1.md' } as vscodeTypes.Uri)).toBe('# hello\n');
        expect(p.provideTextDocumentContent({ path: '/missing.md' } as vscodeTypes.Uri)).toContain('Not available');
    });

    it('X-4 export uses the save dialog and writes once to the chosen path', async () => {
        const dest = path.join(tmpDir(), 'out.md');
        const m = createVscodeMock({ saveTarget: dest });
        const c = ctx();
        activate(c as unknown as vscodeTypes.ExtensionContext, asApi(m));
        await m.commands.executeCommand('axyomeLite.refresh');
        const fixtureFile = path.join(__dirname, 'fixtures', 'claude-session.jsonl');
        const node: ChatNode = { kind: 'conversation', ref: { assistant: 'claude', id: 'claude:fx', file: fixtureFile, size: 1, mtimeMs: 1 } };
        await m.commands.executeCommand('axyomeLite.exportConversation', node);
        expect(m.calls.filter((x) => x.name === 'window.showSaveDialog')).toHaveLength(1);
        expect(fs.readFileSync(dest, 'utf8')).toContain('# Build script walkthrough');
    });

    it('X-5 hand-off with Axyome XM installed runs its dashboard command', async () => {
        const m = createVscodeMock({ xmInstalled: true });
        expect(await xmHandoff(asApi(m))).toBe('xm');
        expect(m.calls.some((x) => x.name === 'commands.executeCommand' && x.args[0] === 'axyome-xm.showDashboard')).toBe(true);
        expect(m.calls.some((x) => x.name === 'env.openExternal')).toBe(false);
    });

    it('X-6 without XM: a click opens the listing', async () => {
        const m = createVscodeMock({ xmInstalled: false });
        expect(await xmHandoff(asApi(m))).toBe('listing');
        expect(m.calls.find((x) => x.name === 'env.openExternal')?.args[0]).toContain('itemName=axyome-ai.axyome-ai-xm');
    });

    it('NX-T12 exportChat (F-4): the first export, XM not installed, shows only "exported", never a word about XM', async () => {
        const h = makeTmpHome();
        const out = tmpDir('lite-out-');
        const m = createVscodeMock({ xmInstalled: false, saveTarget: path.join(out, 'chat.md') });
        const ref: SessionRef = { assistant: 'claude', id: 'claude:x', file: h.files.claude1, size: fs.statSync(h.files.claude1).size, mtimeMs: 1 };
        const deps = { api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => ({ roots: [], sessions: [ref], editorDirs: [], claudeSubagents: [] }) };
        expect(await exportChat(deps, ref)).toBe('saved');
        const infos = m.calls.filter((x) => x.name === 'window.showInformationMessage').map((x) => String(x.args[0]));
        expect(infos).toEqual(['Axyome Lite: exported to chat.md']);
        expect(infos.join(' ')).not.toMatch(/Axyome XM/);
        expect('maybeShowXmHint' in xmHandoffModule).toBe(false);
    });

    it('X-7 (#348) the Stats tab names the largest chats by title, as the Chats view does', async () => {
        const h = makeTmpHome();
        const saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
        process.env.HOME = h.home;
        delete process.env.CODEX_HOME;
        try {
            ChatsPanel.current = undefined;
            const m = createVscodeMock();
            activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
            await m.commands.executeCommand('axyomeLite.showDashboard');
            const panel = ChatsPanel.current as unknown as ChatsPanel;
            expect(await panel.handle({ command: 'stats', days: 30 })).toBe('done');
            const msg = m.panels[m.panels.length - 1].posted.find((x) => (x as { type: string }).type === 'stats') as { stats: StatsData };
            // The page shows the title, else (no title anywhere) the 8-character short ID.
            const shown = msg.stats.largest.map((l) => ({ text: l.title ?? l.id.split(':')[1].slice(0, 8), assistant: ASSISTANT_LABEL[l.assistant] }));
            expect(shown.map((s) => s.assistant)).toEqual(expect.arrayContaining(['Claude Code', 'Copilot']));
            const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
            const label = (s: SessionRef): string => s.title ?? peekSession(s, (f) => readHead(f, 64 * 1024)).title ?? s.id.split(':')[1].slice(0, 8);
            const expected = new Set(d.sessions.map(label));
            for (const s of shown) {
                expect(expected.has(s.text)).toBe(true);
                expect(s.text).not.toMatch(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i);
            }
            expect(shown.find((s) => s.assistant === 'Claude Code')?.text).toBe('Build script walkthrough');
            expect(shown.find((s) => s.assistant === 'Copilot')?.text).toBe('How do I read a file in Node?');
        } finally {
            ChatsPanel.current = undefined;
            for (const [k, v] of Object.entries(saved)) { if (v === undefined) { delete process.env[k]; } else { process.env[k] = v; } }
        }
    });
});

/** PV-T1…PV-T3: a click opens the chat formatted; the source stays one right-click away. X-8, X-9: the Chats panel. */
describe('open a chat', () => {
    const fixtureFile = path.join(__dirname, 'fixtures', 'claude-session.jsonl');
    const node: ChatNode = { kind: 'conversation', ref: { assistant: 'claude', id: 'claude:fx', file: fixtureFile, size: 1, mtimeMs: 1 } };
    const bootOf = (html: string): Boot => {
        const i = html.indexOf('id="boot">') + 10;
        return JSON.parse(html.slice(i, html.indexOf('</script>', i))) as Boot;
    };

    // The dashboard's "Open as preview" button calls openPreview (0.4.5 removed the openChatIn setting).
    const previewDeps = (m: ReturnType<typeof createVscodeMock>) => ({ api: asApi(m), docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => ({ roots: [], sessions: [node.ref], editorDirs: [], claudeSubagents: [] }) });

    it('PV-T1 openPreview: the Markdown preview opens, not the text editor', async () => {
        const m = createVscodeMock();
        await openPreview(previewDeps(m), node.ref);
        const preview = m.calls.filter((x) => x.name === 'commands.executeCommand' && x.args[0] === 'markdown.showPreview');
        expect(preview).toHaveLength(1);
        expect(String(preview[0].args[1])).toBe('axyome-lite:/claude/fx.md');
        expect(m.calls.some((x) => x.name === 'window.showTextDocument')).toBe(false);
    });

    it('PV-T2 openPreview without a Markdown preview: the source editor opens instead, with no error', async () => {
        const m = createVscodeMock();
        const run = m.commands.executeCommand;
        m.commands.executeCommand = async (id: string, ...args: unknown[]): Promise<unknown> => {
            if (id === 'markdown.showPreview') { m.calls.push({ name: 'commands.executeCommand', args: [id, ...args] }); throw new Error(`command '${id}' not found`); }
            return run(id, ...args);
        };
        await openPreview(previewDeps(m), node.ref);
        const shown = m.calls.filter((x) => x.name === 'window.showTextDocument');
        expect(shown).toHaveLength(1);
        expect(shown[0].args[1]).toEqual({ preview: true });
        expect(m.calls.some((x) => x.name === 'window.showErrorMessage')).toBe(false);
    });

    it('PV-T3 "Open chat as Markdown source" opens the text: the redacted export Markdown', async () => {
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        await m.commands.executeCommand('axyomeLite.openConversationSource', node);
        expect(m.calls.filter((x) => x.name === 'window.showTextDocument')).toHaveLength(1);
        expect(m.calls.some((x) => x.name === 'commands.executeCommand' && x.args[0] === 'markdown.showPreview')).toBe(false);
        const provider = m.calls.find((x) => x.name === 'workspace.registerTextDocumentContentProvider')?.args[1] as ConversationDocumentProvider;
        const uri = m.calls.find((x) => x.name === 'workspace.openTextDocument')?.args[0] as string;
        const expected = renderConversationMarkdown(await readConversation(node.ref), { redact: true, footer: true });
        expect(provider.provideTextDocumentContent({ path: uri.slice('axyome-lite:'.length) } as vscodeTypes.Uri)).toBe(expected);
    });

    it('X-8b a vscode:// open link (the #liteChats link, #410) runs openConversation with that chat ID; another link does nothing', async () => {
        ChatsPanel.current = undefined;
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        expect(m.uriHandlers).toHaveLength(1);
        const opens = () => m.calls.filter((x) => x.name === 'commands.executeCommand' && x.args[0] === 'axyomeLite.openConversation');
        await m.uriHandlers[0].handleUri({ path: '/other/claude:fx' });
        expect(opens()).toHaveLength(0);
        await m.uriHandlers[0].handleUri({ path: '/open/claude:fx' });
        expect(opens().map((x) => x.args.slice(1))).toEqual([['claude:fx']]);
        ChatsPanel.current = undefined;
    });

    it('X-8 openConversation opens the dashboard\'s Chats tab on that chat; an old stored openChatIn "preview" is ignored', async () => {
        ChatsPanel.current = undefined;
        const m = createVscodeMock({ config: { 'axyomeLite.openChatIn': 'preview' } });
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        await m.commands.executeCommand('axyomeLite.openConversation', node);
        expect(m.calls.some((x) => x.name === 'window.createWebviewPanel')).toBe(false);
        expect(m.panels).toHaveLength(1);
        expect(m.panels[0].viewType).toBe('axyomeLite.dashboard');
        expect(bootOf(m.panels[0].html)).toMatchObject({ tab: 'chats', openId: 'claude:fx' });
        expect(m.calls.some((x) => x.name === 'commands.executeCommand' && x.args[0] === 'markdown.showPreview')).toBe(false);
        ChatsPanel.current = undefined;
    });

    it('X-9 "My chats" opens the dashboard on the Home tab (no static page)', async () => {
        ChatsPanel.current = undefined;
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        await m.commands.executeCommand('axyomeLite.showDashboard');
        expect(m.panels).toHaveLength(1);
        expect(bootOf(m.panels[0].html).tab).toBe('home');
        expect(m.panels[0].html).toContain("script-src 'nonce-");
        expect(m.panels[0].viewType).toBe('axyomeLite.dashboard');
        ChatsPanel.current = undefined;
    });
});

/** E-W1…E-W4: the "My AI coding year" command and panel. */
describe('wrapped panel', () => {
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    const data = { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"></svg>', text: 'My AI coding year 2026: 3 chats.', year: 2026 };

    it('E-W1 the command is registered by activate and contributed by the manifest', () => {
        const m = createVscodeMock();
        activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
        expect(m.commandsRegistered.has('axyomeLite.showWrapped')).toBe(true);
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { contributes: { commands: { command: string; title: string }[] } };
        expect(pkg.contributes.commands.find((c) => c.command === 'axyomeLite.showWrapped')?.title).toBe('My AI Coding Year');
        expect(COMMANDS).toContain('axyomeLite.showWrapped');
    });

    it('E-W2 the panel runs scripts only with a nonce, loads no local resource and keeps the note under the card', () => {
        const m = createVscodeMock();
        showWrappedPanel(asApi(m), { ...data, note: 'Claude Code removes chats after 30 days by default (cleanupPeriodDays).' });
        const call = m.calls.find((c) => c.name === 'window.createWebviewPanel');
        const options = call?.args[3] as { enableScripts: boolean; localResourceRoots: unknown[]; enableCommandUris: unknown };
        expect(options.enableScripts).toBe(true);
        expect(options.localResourceRoots).toEqual([]);
        expect(options.enableCommandUris).toBe(false);
        const html = m.panels[0].html;
        const nonce = html.match(/script-src 'nonce-([A-Za-z0-9+/=]+)'/)?.[1];
        expect(nonce).toBeTruthy();
        expect(html).toContain(`<script nonce="${nonce}">`);
        expect(html).toMatch(/default-src 'none'/);
        expect(html.indexOf('cleanupPeriodDays')).toBeGreaterThan(html.indexOf('</svg>'));
        expect(m.panels[0].messageHandlers).toHaveLength(1);
    });

    it('E-W3 savePng writes the PNG bytes once to the chosen file; a cancelled dialog writes nothing', async () => {
        const dest = path.join(tmpDir(), 'card.png');
        const m = createVscodeMock({ saveTarget: dest });
        const msg = { type: 'savePng', dataUrl: `data:image/png;base64,${PNG.toString('base64')}` };
        expect(await handleWrappedMessage(asApi(m), msg, data)).toBe('saved');
        const written = fs.readFileSync(dest);
        expect([...written.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
        expect(written.equals(PNG)).toBe(true);
        expect(m.calls.filter((c) => c.name === 'window.showSaveDialog')).toHaveLength(1);
        const cancel = createVscodeMock();
        expect(await handleWrappedMessage(asApi(cancel), msg, data)).toBe('cancelled');
        expect(cancel.calls.filter((c) => c.name === 'window.showSaveDialog')).toHaveLength(1);
        // saveSvg writes the card text; copyText fills the clipboard.
        const svgDest = path.join(tmpDir(), 'card.svg');
        expect(await handleWrappedMessage(asApi(createVscodeMock({ saveTarget: svgDest })), { type: 'saveSvg' }, data)).toBe('saved');
        expect(fs.readFileSync(svgDest, 'utf8')).toBe(data.svg);
        const clip = createVscodeMock();
        expect(await handleWrappedMessage(asApi(clip), { type: 'copyText' }, data)).toBe('copied');
        expect(clip.calls.find((c) => c.name === 'env.clipboard.writeText')?.args[0]).toBe(data.text);
    });

    it('E-W4 a non-PNG data URL, an oversized one, an unknown type and a write into a chat store are never written', async () => {
        const dest = path.join(tmpDir(), 'x.png');
        const m = createVscodeMock({ saveTarget: dest });
        const gif = `data:image/png;base64,${Buffer.from('GIF89a-not-a-png').toString('base64')}`;
        expect(await handleWrappedMessage(asApi(m), { type: 'savePng', dataUrl: gif }, data)).toBe('ignored');
        expect(await handleWrappedMessage(asApi(m), { type: 'savePng', dataUrl: `data:image/png;base64,${'A'.repeat(12 * 1024 * 1024)}` }, data)).toBe('ignored');
        expect(await handleWrappedMessage(asApi(m), { type: 'deleteEverything' }, data)).toBe('ignored');
        expect(await handleWrappedMessage(asApi(m), null, data)).toBe('ignored');
        expect(m.calls.filter((c) => c.name === 'window.showSaveDialog')).toHaveLength(0);
        expect(fs.existsSync(dest)).toBe(false);
        const store = tmpDir();
        const inStore = createVscodeMock({ saveTarget: path.join(store, 'card.svg') });
        expect(await handleWrappedMessage(asApi(inStore), { type: 'saveSvg' }, data, [store])).toBe('refused');
        expect(fs.existsSync(path.join(store, 'card.svg'))).toBe(false);
    });
});

describe('progress in VS Code (PB-7, PB-10)', () => {
    it('PB-T16 My AI coding year: a cancellable notification with the count; Cancel opens no panel; listing shows the view progress', async () => {
        const h = makeTmpHome();
        const saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
        process.env.HOME = h.home;
        delete process.env.CODEX_HOME;
        try {
            const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
            const at = new Date(Date.now() - 3600_000);
            for (const s of d.sessions) { fs.utimesSync(s.file, at, at); }
            const year = new Date().getFullYear();
            const m = createVscodeMock();
            activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(m));
            await m.commands.executeCommand('axyomeLite.showWrapped');
            expect(m.progressRuns.some((r) => JSON.stringify(r.options.location) === JSON.stringify({ viewId: 'axyomeLite.dashboard' }))).toBe(true); // 0.4.5: the only view
            const run = m.progressRuns.find((r) => r.options.location === m.ProgressLocation.Notification);
            expect(run?.options).toMatchObject({ cancellable: true, title: `Axyome Lite: My AI coding year ${year}` });
            const last = run?.reports.at(-1)?.message ?? '';
            expect(last).toMatch(new RegExp(`^Reading your ${year} chats: (\\d+) of \\1$`));
            expect(m.calls.filter((c) => c.name === 'window.createWebviewPanel' && c.args[0] === 'axyomeLite.wrapped')).toHaveLength(1);

            const cancel = createVscodeMock({ cancelAfterReports: 1 });
            activate(ctx() as unknown as vscodeTypes.ExtensionContext, asApi(cancel));
            await cancel.commands.executeCommand('axyomeLite.showWrapped');
            expect(cancel.calls.filter((c) => c.name === 'window.createWebviewPanel' && c.args[0] === 'axyomeLite.wrapped')).toHaveLength(0);
        } finally {
            for (const [k, v] of Object.entries(saved)) { if (v === undefined) { delete process.env[k]; } else { process.env[k] = v; } }
        }
    });
});
