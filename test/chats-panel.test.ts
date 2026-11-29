/** PN-*: the Chats panel host side (shell, messages, titles, bundle rules) and ST-0 (perDayByAssistant). */
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { beforeAll, describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import type { Discovery } from '../src/locate';
import { LiteError, type Conversation, type SessionRef } from '../src/model';
import { collectChatStats } from '../src/stats/collect';
import type { RecentTokens } from '../src/stats/tokens';
import { ChatsPanel, fillTitles, handleChatsMessage, renderChatsShell, sessionRows, TITLE_BATCH, type PanelDeps } from '../src/vscode/chats-panel';
import { ChatsTreeProvider } from '../src/vscode/chats-tree';
import { discoverAll } from '../src/locate';
import { toWebviewMessage, type Boot, type HostMessage } from '../src/vscode/chats-protocol';
import { ConversationDocumentProvider } from '../src/vscode/preview';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { makeTmpHome, tmpDir } from './helpers';

const ROOT = path.join(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'claude-session.jsonl');
const TOKEN = `ghp_${'A1b2'.repeat(9)}`;

const TOKENS: RecentTokens = {
    hours: 168, filesRead: 2, copilot: null,
    claude: { input: 10, output: 20, cacheRead: 30, cacheWrite: 40, total: 100, records: 2 },
    codex: null,
};

function conv(ref: SessionRef, turns?: Conversation['turns']): Conversation {
    return {
        assistant: ref.assistant, id: ref.id, title: `Title of ${ref.id}`, file: ref.file,
        turns: turns ?? [
            { role: 'user', text: `my token is ${TOKEN}` },
            { role: 'assistant', text: 'Two blocks:\n\n```js\nconst a = 1;\n```\n\n```\nsecond\n```', tools: ['Read src/a.ts'] },
        ],
    };
}

async function setup(opts: { config?: Record<string, unknown>; saveTarget?: string; read?: PanelDeps['read']; sessions?: SessionRef[]; store?: string } = {}) {
    const m = createVscodeMock({ config: opts.config, saveTarget: opts.saveTarget });
    const store = opts.store ?? tmpDir('lite-store-');
    const sessions: SessionRef[] = opts.sessions ?? [
        { assistant: 'claude', id: 'claude:one', file: FIXTURE, project: 'demo', size: 2000, mtimeMs: 3000 },
        { assistant: 'codex', id: 'codex:two', file: '/x/two.jsonl', size: 10, mtimeMs: 2000, title: 'Indexed' },
        { assistant: 'copilot', id: 'copilot:three', file: '/x/three.json', size: 99, mtimeMs: 1000 },
    ];
    const d: Discovery = { roots: [{ assistant: 'claude', path: store, exists: true, files: 1, bytes: 1 }], sessions, editorDirs: [], claudeSubagents: [] };
    const reads: string[] = [];
    const deps: PanelDeps = {
        actions: { api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => d },
        refresh: async () => d,
        titleOf: (r) => `T ${r.id}`,
        labelOf: (r) => ({ title: `T ${r.id}` }),
        read: opts.read ?? (async (r) => { reads.push(r.id); return conv(r); }),
        tokens: async () => TOKENS,
        now: () => Date.parse('2026-11-28T12:00:00Z'),
    };
    ChatsPanel.current = undefined;
    const p = await ChatsPanel.show(deps, 'chats');
    return { m, p, deps, reads, panel: m.panels[m.panels.length - 1], store };
}

const posted = (panel: { posted: unknown[] }): HostMessage[] => panel.posted as HostMessage[];

describe('chats panel shell', () => {
    it('PN-S1 CSP with one nonce, boot JSON without "<", no inline handler, no remote URL', () => {
        const boot: Boot = { tab: 'chats', days: 30, redact: true, sessions: [{ id: 'claude:x', assistant: 'claude', title: '</script><b onclick="x">', mtimeMs: 1, size: 1 }] };
        const html = renderChatsShell(boot, 'NONCE123', 'console.log(1)', 'body{}');
        expect(html).toContain(`content="default-src 'none'; img-src data:; style-src 'nonce-NONCE123'; script-src 'nonce-NONCE123';"`);
        expect(html.match(/<script nonce="NONCE123">/g)).toHaveLength(1);
        expect(html).toContain('<style nonce="NONCE123">');
        const json = html.slice(html.indexOf('id="boot">') + 10, html.indexOf('</script>', html.indexOf('id="boot">')));
        expect(json).not.toContain('<');
        expect((JSON.parse(json) as Boot).sessions[0].title).toBe('</script><b onclick="x">');
        // Outside the JSON data (where the title above is inert text), no element carries an inline handler.
        const markup = html.replace(json, '');
        expect(markup).not.toMatch(/\son[a-z]+=/i);
        expect(html).not.toMatch(/https?:\/\//);
    });

    it('PN-P1 one panel with least-privilege options; a second show reveals it', async () => {
        const { m, deps } = await setup();
        const opts = m.calls.find((c) => c.name === 'window.createWebviewPanel')?.args[3];
        expect(opts).toEqual({ enableScripts: true, enableFindWidget: true, enableCommandUris: false, localResourceRoots: [] });
        await ChatsPanel.show(deps, 'stats', 'claude:one');
        expect(m.calls.filter((c) => c.name === 'window.createWebviewPanel')).toHaveLength(1);
        expect(m.panels[0].revealed).toBe(1);
        expect(posted(m.panels[0]).at(-1)).toEqual({ type: 'show', tab: 'stats', openId: 'claude:one' });
    });
});

describe('chats panel messages', () => {
    it('PN-M1 unknown, incomplete, unlisted and path-carrying messages are ignored and read nothing', async () => {
        const { p, reads } = await setup();
        for (const msg of [{ command: 'nope' }, { command: 'open' }, { command: 'open', id: 'claude:missing' }, { command: 'open', id: 'claude:one', file: 'C:/x' }, null, 'open']) {
            expect(await handleChatsMessage(p, msg)).toBe('ignored');
        }
        expect(reads).toEqual([]);
        expect(toWebviewMessage({ command: 'stats', days: 12 })).toBeUndefined();
    });

    it('PN-M2 export into a chat store is refused and writes nothing', async () => {
        const store = tmpDir('lite-store-');
        const target = path.join(store, 'inside.md');
        const { p, m } = await setup({ store, saveTarget: target });
        expect(await handleChatsMessage(p, { command: 'export', id: 'claude:one' })).toBe('refused');
        expect(fs.existsSync(target)).toBe(false);
        expect(m.calls.some((c) => c.name === 'window.showErrorMessage')).toBe(true);
    });

    it('PN-M3 copyCode copies the host\'s own text of that block; a missing block is ignored', async () => {
        const { p, m } = await setup();
        expect(await handleChatsMessage(p, { command: 'copyCode', id: 'claude:one', turn: 1, block: 1 })).toBe('done');
        expect(m.calls.find((c) => c.name === 'env.clipboard.writeText')?.args[0]).toBe('second');
        expect(await handleChatsMessage(p, { command: 'copyCode', id: 'claude:one', turn: 1, block: 9 })).toBe('ignored');
        expect(m.calls.filter((c) => c.name === 'env.clipboard.writeText')).toHaveLength(1);
    });

    it('PN-M4 openLink opens only http, https and mailto', async () => {
        const { p, m } = await setup();
        const urls = ['https://a.example/x', 'mailto:b@example.com', 'command:workbench.action.quit', 'file:///c/x', 'javascript:alert(1)', 'vscode://d/e', 'not a url'];
        const results = [];
        for (const url of urls) { results.push(await handleChatsMessage(p, { command: 'openLink', url })); }
        expect(results).toEqual(['done', 'done', 'ignored', 'ignored', 'ignored', 'ignored', 'ignored']);
        expect(m.calls.filter((c) => c.name === 'env.openExternal').map((c) => c.args[0])).toEqual(['https://a.example/x', 'mailto:b@example.com']);
    });

    it('PN-M5 the redaction setting applies to every page sent to the panel', async () => {
        for (const [redact, expectToken] of [[true, false], [false, true]] as const) {
            const { p, panel } = await setup({ config: { 'axyomeLite.export.redactSecrets': redact } });
            expect(await handleChatsMessage(p, { command: 'open', id: 'claude:one', fromTurn: 0 })).toBe('done');
            const page = posted(panel).find((x) => x.type === 'chat') as Extract<HostMessage, { type: 'chat' }>;
            expect(page.turns[0].text.includes(TOKEN)).toBe(expectToken);
            if (redact) { expect(page.turns[0].text).toContain('[REDACTED]'); }
            expect(page).toMatchObject({ id: 'claude:one', title: 'Title of claude:one', assistant: 'claude', from: 0, more: false, total: 2, size: 2000 });
            expect(page.turns[1].tools).toEqual(['Read src/a.ts']);
        }
    });

    it('PN-M6 a reader error (e.g. a Copilot file over 64 MB) reaches the panel as chatError', async () => {
        const { p, panel } = await setup({ read: async () => { throw new LiteError('three.json is 70.0 MB; files over 64 MB are not opened', 'too-large'); } });
        expect(await handleChatsMessage(p, { command: 'open', id: 'copilot:three', fromTurn: 0 })).toBe('done');
        expect(posted(panel).find((x) => x.type === 'chatError')).toEqual({ type: 'chatError', id: 'copilot:three', message: 'three.json is 70.0 MB; files over 64 MB are not opened' });
    });

    it('PN-M7 stats: figures at once with tokens "counting", then the token totals', async () => {
        const { p, panel } = await setup();
        expect(await handleChatsMessage(p, { command: 'stats', days: 7 })).toBe('done');
        const stats = posted(panel).filter((x) => x.type === 'stats') as Extract<HostMessage, { type: 'stats' }>[];
        expect(stats).toHaveLength(2);
        expect(stats[0].stats.tokens).toBe('counting');
        expect(stats[1].stats.tokens).toEqual({ claude: TOKENS.claude, codex: null });
        expect(stats[0].stats.perDayByAssistant).toHaveLength(7);
        expect(stats[0].stats.largest.map((l) => l.title)).toEqual(['T claude:one', 'T copilot:three', 'Indexed']);
    });
});

describe('fillTitles', () => {
    it('PN-T1 posts titles in batches and stops when the signal aborts', async () => {
        const sessions: SessionRef[] = Array.from({ length: 120 }, (_, i) => ({ assistant: 'claude', id: `claude:${i}`, file: `/x/${i}`, size: 1, mtimeMs: i }));
        const posts: HostMessage[] = [];
        let peeks = 0;
        const signal = { aborted: false };
        await fillTitles(sessions, (x) => { posts.push(x); if (posts.length === 2) { signal.aborted = true; } }, signal, (r) => { peeks++; return { title: `t${r.id}` }; });
        expect(posts).toHaveLength(2);
        expect(Object.keys((posts[0] as Extract<HostMessage, { type: 'titles' }>).titles)).toHaveLength(TITLE_BATCH);
        expect((posts[0] as Extract<HostMessage, { type: 'titles' }>).titles['claude:119']).toBe('tclaude:119');
        expect(peeks).toBeLessThanOrEqual(2 * TITLE_BATCH);
    });
});

describe('#369 Claude Code project names', () => {
    it('PJ-T1 sessionRows sends no Claude Code storage slug; other projects are kept', () => {
        const rows = sessionRows([
            { assistant: 'claude', id: 'claude:a', file: '/a', project: '-home-test-demo-repo', size: 1, mtimeMs: 2 },
            { assistant: 'codex', id: 'codex:b', file: '/b', project: 'api', size: 1, mtimeMs: 1 },
        ]);
        expect(rows[0]).toMatchObject({ id: 'claude:a' });
        expect(rows[0].project).toBeUndefined();
        expect(rows[1].project).toBe('api');
    });

    it('PJ-T2 fillTitles also sends the Claude Code folder name, even for a titled session', async () => {
        const sessions: SessionRef[] = [
            { assistant: 'claude', id: 'claude:t', file: '/t', project: '-home-test-demo-repo', size: 1, mtimeMs: 2, title: 'Indexed' },
            { assistant: 'codex', id: 'codex:u', file: '/u', project: 'api', size: 1, mtimeMs: 1 },
        ];
        const posts: HostMessage[] = [];
        await fillTitles(sessions, (x) => posts.push(x), { aborted: false }, (r) => (r.assistant === 'claude' ? { title: 'Indexed', project: 'demo-repo' } : { title: 'Codex first prompt' }));
        expect(posts).toHaveLength(1);
        const m = posts[0] as Extract<HostMessage, { type: 'titles' }>;
        expect(m.titles).toEqual({ 'claude:t': 'Indexed', 'codex:u': 'Codex first prompt' });
        expect(m.projects).toEqual({ 'claude:t': 'demo-repo' });
    });

    it('PJ-T3 ChatsTreeProvider.labelOf: the cwd folder for Claude Code, none for Codex', async () => {
        const h = makeTmpHome();
        const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
        const tree = new ChatsTreeProvider(createVscodeMock() as unknown as typeof vscodeTypes);
        tree.setSessions(d.sessions);
        const claude = d.sessions.find((s) => s.file === h.files.claude1) as SessionRef;
        const codex = d.sessions.find((s) => s.assistant === 'codex') as SessionRef;
        expect(claude.project).not.toBe('demo-repo');
        expect(tree.labelOf(claude)).toEqual({ title: 'Build script walkthrough', project: 'demo-repo' });
        expect(tree.labelOf(codex)).toEqual({ title: 'Parser tests', project: undefined });
    });
});

describe('webview bundle', () => {
    let web: { js: string; css: string };
    beforeAll(async () => {
        const b = (await import(pathToFileURL(path.join(ROOT, 'scripts', 'build.mjs')).href)) as { buildWebview(): Promise<{ js: string; css: string }> };
        web = await b.buildWebview();
    }, 120_000);

    it('PN-B1 nothing in the script or style can close its element', () => {
        expect(web.js).not.toMatch(/<\/script/i);
        expect(web.css).not.toMatch(/<\/style/i);
        expect(web.js).not.toContain('<!--');
    });

    it('PN-B2 no HTML-string sinks and no code from strings', () => {
        for (const sink of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
            expect(web.js.includes(sink), sink).toBe(false);
        }
    });

    it('PN-B3 no network API in the page', () => {
        for (const api of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'importScripts', 'fetch(']) {
            expect(web.js.includes(api), api).toBe(false);
        }
    });

    it('Z-1 the page script stays small (≤ 45 KB minified)', () => {
        expect(web.js.length).toBeGreaterThan(5000);
        expect(Buffer.byteLength(web.js) + Buffer.byteLength(web.css)).toBeLessThanOrEqual(45 * 1024);
    });
});

describe('collectChatStats', () => {
    it('ST-0 perDayByAssistant splits perDay by assistant', () => {
        const now = Date.parse('2026-11-28T12:00:00');
        const day = 24 * 3600 * 1000;
        const refs: SessionRef[] = [
            { assistant: 'copilot', id: 'copilot:a', file: '/a', size: 1, mtimeMs: now },
            { assistant: 'claude', id: 'claude:b', file: '/b', size: 1, mtimeMs: now },
            { assistant: 'claude', id: 'claude:c', file: '/c', size: 1, mtimeMs: now - day },
            { assistant: 'codex', id: 'codex:d', file: '/d', size: 1, mtimeMs: now - 2 * day },
        ];
        const s = collectChatStats(refs, { days: 3, now });
        expect(s.perDayByAssistant.map((d) => [d.copilot, d.claude, d.codex])).toEqual([[0, 0, 1], [0, 1, 0], [1, 1, 0]]);
        s.perDay.forEach((d, i) => {
            const x = s.perDayByAssistant[i];
            expect(x.date).toBe(d.date);
            expect(x.copilot + x.claude + x.codex).toBe(d.count);
        });
    });
});
