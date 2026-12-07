/** PN-*: the Chats panel host side (shell, messages, titles, bundle rules) and ST-0 (perDayByAssistant). */
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { beforeAll, describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import type { Discovery } from '../src/locate';
import { LiteError, type Conversation, type SessionRef } from '../src/model';
import { collectChatStats } from '../src/stats/collect';
import { CACHE_FILE, type CacheFs } from '../src/usage/cache';
import { UsageService } from '../src/usage/worker';
import { ChatsPanel, DASHBOARD_VIEW, fillTitles, handleChatsMessage, renderChatsShell, sessionRows, TITLE_BATCH, type PanelDeps } from '../src/vscode/chats-panel';
import { DashboardViewProvider } from '../src/vscode/dashboard-view';
import { ChatsTreeProvider } from '../src/vscode/chats-tree';
import { discoverAll } from '../src/locate';
import { toWebviewMessage, type Boot, type HostMessage } from '../src/vscode/chats-protocol';
import { ConversationDocumentProvider } from '../src/vscode/preview';
import { EXPORT_NOTIFY_COUNT, exportMany } from '../src/vscode/actions';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { makeTmpHome, tmpDir } from './helpers';

const ROOT = path.join(__dirname, '..');
const FIXTURE = path.join(__dirname, 'fixtures', 'claude-session.jsonl');
const TOKEN = `ghp_${'A1b2'.repeat(9)}`;


function conv(ref: SessionRef, turns?: Conversation['turns']): Conversation {
    return {
        assistant: ref.assistant, id: ref.id, title: `Title of ${ref.id}`, file: ref.file,
        turns: turns ?? [
            { role: 'user', text: `my token is ${TOKEN}` },
            { role: 'assistant', text: 'Two blocks:\n\n```js\nconst a = 1;\n```\n\n```\nsecond\n```', tools: ['Read src/a.ts'] },
        ],
    };
}

async function setup(opts: { config?: Record<string, unknown>; saveTarget?: string; openFolder?: string; read?: PanelDeps['read']; sessions?: SessionRef[]; store?: string; usage?: PanelDeps['usage']; cleanupDays?: number } = {}) {
    const m = createVscodeMock({ config: opts.config, saveTarget: opts.saveTarget, openFolder: opts.openFolder });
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
        usage: opts.usage,
        cleanup: () => ({ days: opts.cleanupDays ?? 30, fromSetting: opts.cleanupDays !== undefined }),
        cacheBytes: () => 1234,
        now: () => Date.parse('2026-11-28T12:00:00Z'),
    };
    ChatsPanel.current = undefined;
    ChatsPanel.pending = undefined;
    m.window.registerWebviewViewProvider(DASHBOARD_VIEW, new DashboardViewProvider(deps));
    const p = (await ChatsPanel.show(deps, 'chats')) as ChatsPanel;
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

    it('PN-P1 one view with least-privilege options; a second show focuses it and switches the tab', async () => {
        const { m, deps } = await setup();
        expect(m.panels[0].options).toEqual({ enableScripts: true, enableCommandUris: false, localResourceRoots: [] });
        await ChatsPanel.show(deps, 'ai', 'claude:one');
        expect(m.panels).toHaveLength(1);
        expect(m.calls.some((c) => c.name === 'window.createWebviewPanel')).toBe(false);
        expect(m.panels[0].revealed).toBe(2);
        expect(posted(m.panels[0]).at(-1)).toEqual({ type: 'show', tab: 'ai', openId: 'claude:one' });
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

    it('PN-M7 stats: the chats figures in one message (tokens moved to the usage message)', async () => {
        const { p, panel } = await setup();
        expect(await handleChatsMessage(p, { command: 'stats', days: 7 })).toBe('done');
        const stats = posted(panel).filter((x) => x.type === 'stats') as Extract<HostMessage, { type: 'stats' }>[];
        expect(stats).toHaveLength(1);
        expect('tokens' in stats[0].stats).toBe(false);
        expect(stats[0].stats.perDayByAssistant).toHaveLength(7);
        expect(stats[0].stats.largest.map((l) => l.title)).toEqual(['T claude:one', 'T copilot:three', 'Indexed']);
    });
});

/** A fs for the usage cache that records unlink and open calls, in order. */
function recordingCacheFs(log: string[]): CacheFs {
    return {
        readFileSync: fs.readFileSync, existsSync: fs.existsSync, closeSync: fs.closeSync, fsyncSync: fs.fsyncSync, writeFileSync: fs.writeFileSync,
        renameSync: fs.renameSync, copyFileSync: fs.copyFileSync, mkdirSync: fs.mkdirSync,
        openSync: ((f: fs.PathLike, flags: fs.OpenMode) => { log.push(`open ${path.basename(String(f))}`); return fs.openSync(f, flags); }) as CacheFs['openSync'],
        unlinkSync: (f: fs.PathLike) => { log.push(`unlink ${path.basename(String(f))}`); fs.unlinkSync(f); },
    };
}

describe('chats panel: usage', () => {
    it('PN-U1 usage: progress, then the figures; rebuild deletes the cache before the scan; a bad period is ignored', async () => {
        const storage = tmpDir('lite-usage-');
        const log: string[] = [];
        const usage = new UsageService({ storageDir: storage, cacheEnabled: () => true, fs: recordingCacheFs(log) });
        const { p, panel } = await setup({ usage });
        expect(await handleChatsMessage(p, { command: 'usage', period: 7 })).toBe('done');
        const types = posted(panel).map((x) => x.type).filter((t) => t === 'usage' || t === 'usageProgress');
        expect(types[0]).toBe('usageProgress');
        expect(types.at(-1)).toBe('usage');
        const last = posted(panel).at(-1) as Extract<HostMessage, { type: 'usage' }>;
        expect(last.partial).toBe(false);
        expect(last.usage.period).toBe(7);
        expect(last.usage.cacheBytes).toBe(1234);
        expect(last.usage.coverage).toContain('2 chats could not be read.');
        expect(fs.existsSync(path.join(storage, CACHE_FILE))).toBe(true);
        log.length = 0;
        expect(await handleChatsMessage(p, { command: 'usage', period: 7, rebuild: true })).toBe('done');
        expect(log[0]).toBe(`unlink ${CACHE_FILE}`);
        expect(log.indexOf(`unlink ${CACHE_FILE}`)).toBeLessThan(log.indexOf(`open ${CACHE_FILE}.tmp`));
        expect(await handleChatsMessage(p, { command: 'usage', period: 12 })).toBe('ignored');
        expect(await handleChatsMessage(p, { command: 'usage', period: 'all', assistants: ['nope'] })).toBe('ignored');
    });

    it('PN-U2 filterProject: a project of the last usage data shows the Chats tab filtered; another is ignored', async () => {
        const usage = new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false });
        const { p, panel } = await setup({ usage });
        expect(await handleChatsMessage(p, { command: 'filterProject', project: 'demo-repo' })).toBe('ignored');
        await handleChatsMessage(p, { command: 'usage', period: 'all' });
        expect(await handleChatsMessage(p, { command: 'filterProject', project: 'demo-repo' })).toBe('done');
        expect(posted(panel).at(-1)).toEqual({ type: 'show', tab: 'chats', filter: 'demo-repo' });
        expect(await handleChatsMessage(p, { command: 'filterProject', project: 'C:/Users/x' })).toBe('ignored');
        expect(await handleChatsMessage(p, { command: 'openChat', id: 'claude:one' })).toBe('done');
        expect(posted(panel).at(-1)).toEqual({ type: 'show', tab: 'chats', openId: 'claude:one' });
        expect(await handleChatsMessage(p, { command: 'openChat', id: 'claude:missing' })).toBe('ignored');
    });

    it('PN-U3 exportAtRisk: a folder inside a chat store is refused; a valid one gets one redacted .md per chat due', async () => {
        const now = Date.parse('2026-11-28T12:00:00Z');
        const src = tmpDir('lite-src-');
        const mk = (name: string, ageDays: number): SessionRef => {
            const file = path.join(src, `${name}.jsonl`);
            const rec = { type: 'user', uuid: `u-${name}`, sessionId: name, timestamp: '2026-10-30T10:00:00.000Z', cwd: '/home/test/demo', message: { role: 'user', content: `${name}: my token is ${TOKEN}` } };
            fs.writeFileSync(file, `${JSON.stringify(rec)}
`);
            return { assistant: 'claude', id: `claude:${name}`, file, size: fs.statSync(file).size, mtimeMs: now - ageDays * 24 * 3600 * 1000 };
        };
        const sessions = [mk('due-a', 25), mk('due-b', 28), mk('young', 3)];
        const store = tmpDir('lite-store-');
        const refused = await setup({ sessions, store, openFolder: path.join(store, 'sub'), cleanupDays: 30 });
        expect(await handleChatsMessage(refused.p, { command: 'exportAtRisk' })).toBe('refused');
        expect(fs.existsSync(path.join(store, 'sub'))).toBe(false);
        const out = tmpDir('lite-out-');
        const ok = await setup({ sessions, store, openFolder: out, cleanupDays: 30 });
        expect(await handleChatsMessage(ok.p, { command: 'exportAtRisk' })).toBe('done');
        const files = fs.readdirSync(out).sort();
        expect(files).toHaveLength(2);
        for (const f of files) {
            const md = fs.readFileSync(path.join(out, f), 'utf8');
            expect(md).toContain('[REDACTED]');
            expect(md).not.toContain(TOKEN);
        }
        expect(fs.readFileSync(path.join(out, files[0]), 'utf8') + fs.readFileSync(path.join(out, files[1]), 'utf8')).not.toContain('young:');
        expect(posted(ok.panel).at(-1)).toEqual({ type: 'exported', count: 2, folder: out });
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

    it('Z-1 the page script and style stay small (≤ 70 KB minified, the 0.4.0 dashboard)', () => {
        expect(web.js.length).toBeGreaterThan(5000);
        expect(Buffer.byteLength(web.js) + Buffer.byteLength(web.css)).toBeLessThanOrEqual(70 * 1024);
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

/** PN-L1…PN-L5 (LD-8, LD-9, LD-6): saving a card, exporting a report, opening a file touched by AI. */
describe('chats panel: dashboard actions', () => {
    const NOW = Date.parse('2026-11-28T12:00:00Z');
    const figures = { period: 30 as const, from: '2026-10-30', to: '2026-11-28', prompts: 5, activeDays: 2, streak: 1, longest: 2, tokens: { copilot: 0, claude: 1000, codex: 0 }, credits: null };
    const PNG = 'data:image/png;base64,iVBORw0KGgo=';

    it('PN-L1 saveCard: an SVG holding a project name is refused and nothing written; a clean one writes exactly the chosen file', async () => {
        const { renderPeriodCardSvg } = await import('../src/render/period-card');
        const clean = renderPeriodCardSvg(figures);
        const leaky = clean.replace('My AI coding month', 'My AI coding month demo');
        const out = tmpDir('lite-card-');
        const refused = await setup({ saveTarget: path.join(out, 'leak.svg') });
        expect(await handleChatsMessage(refused.p, { command: 'saveCard', svg: leaky, png: PNG })).toBe('refused');
        expect(refused.m.calls.some((c) => c.name === 'window.showSaveDialog')).toBe(false);
        expect(fs.readdirSync(out)).toEqual([]);

        const svgRun = await setup({ saveTarget: path.join(out, 'card.svg') });
        expect(await handleChatsMessage(svgRun.p, { command: 'saveCard', svg: clean, png: PNG })).toBe('done');
        expect(fs.readFileSync(path.join(out, 'card.svg'), 'utf8')).toBe(clean);
        expect(posted(svgRun.panel).at(-1)).toEqual({ type: 'saved', what: 'card', files: 1 });
        const pngRun = await setup({ saveTarget: path.join(out, 'card.png') });
        expect(await handleChatsMessage(pngRun.p, { command: 'saveCard', svg: clean, png: PNG })).toBe('done');
        expect(fs.readFileSync(path.join(out, 'card.png')).equals(Buffer.from('iVBORw0KGgo=', 'base64'))).toBe(true);
        expect(fs.readdirSync(out).sort()).toEqual(['card.png', 'card.svg']);
        // No PNG could be made in the page: a .png target is refused, not written empty.
        const emptyRun = await setup({ saveTarget: path.join(out, 'empty.png') });
        expect(await handleChatsMessage(emptyRun.p, { command: 'saveCard', svg: clean, png: 'data:image/png;base64,' })).toBe('refused');
        expect(fs.existsSync(path.join(out, 'empty.png'))).toBe(false);
        // Not an SVG, or not a PNG data URL: not even a message.
        expect(await handleChatsMessage(svgRun.p, { command: 'saveCard', svg: '<html>', png: PNG })).toBe('ignored');
        expect(await handleChatsMessage(svgRun.p, { command: 'saveCard', svg: clean, png: 'data:text/html,x' })).toBe('ignored');
    });

    it('PN-L2 exportReport: nothing before the figures; a target in a chat store is refused; a valid one writes one .md', async () => {
        const store = tmpDir('lite-store-');
        const refused = await setup({ store, saveTarget: path.join(store, 'report.md'), usage: new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false }) });
        expect(await handleChatsMessage(refused.p, { command: 'exportReport', includeProjects: false })).toBe('ignored');
        await handleChatsMessage(refused.p, { command: 'usage', period: 7 });
        expect(await handleChatsMessage(refused.p, { command: 'exportReport', includeProjects: false })).toBe('refused');
        expect(fs.existsSync(path.join(store, 'report.md'))).toBe(false);

        const out = tmpDir('lite-report-');
        const ok = await setup({ saveTarget: path.join(out, 'report.md'), usage: new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false }) });
        await handleChatsMessage(ok.p, { command: 'usage', period: 7 });
        expect(await handleChatsMessage(ok.p, { command: 'exportReport', includeProjects: false })).toBe('done');
        expect(fs.readdirSync(out)).toEqual(['report.md']);
        const md = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
        expect(md.startsWith('# AI coding usage: Last 7 days\n')).toBe(true);
        expect(md).toContain('made 2026-11-28 12:00 UTC');
        expect(md).not.toContain('## Projects');
        expect(posted(ok.panel).at(-1)).toEqual({ type: 'saved', what: 'report', files: 1 });
    });

    it('PN-L3 axyomeLite.openDashboard opens the dashboard view on Home', async () => {
        const { activate } = await import('../src/extension');
        ChatsPanel.current = undefined;
        const m = createVscodeMock();
        activate({ subscriptions: [], globalState: createMemento() } as unknown as vscodeTypes.ExtensionContext, m as unknown as typeof vscodeTypes);
        await m.commands.executeCommand('axyomeLite.openDashboard');
        expect(m.panels).toHaveLength(1);
        const html = m.panels[0].html;
        const i = html.indexOf('id="boot">') + 10;
        expect((JSON.parse(html.slice(i, html.indexOf('</script>', i))) as Boot).tab).toBe('home');
        expect(m.panels[0].viewType).toBe('axyomeLite.dashboard');
        ChatsPanel.current = undefined;
    });

    it('PN-L5 openFile: a file inside the workspace opens; one outside, one out of range and one before the figures are ignored', async () => {
        const ws = tmpDir('lite-ws-');
        const inside = path.join(ws, 'src', 'a.ts');
        fs.mkdirSync(path.dirname(inside), { recursive: true });
        fs.writeFileSync(inside, 'export const a = 1;\n');
        const outside = path.join(tmpDir('lite-out-'), 'b.ts');
        fs.writeFileSync(outside, 'export const b = 1;\n');
        const chat = path.join(tmpDir('lite-src-'), 'edits.jsonl');
        const edit = (id: string, file: string, at: string) => JSON.stringify({ type: 'assistant', uuid: id, sessionId: 'e', timestamp: at, cwd: ws, requestId: `r-${id}`, message: { role: 'assistant', model: 'm', content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path: file } }], usage: { input_tokens: 1, output_tokens: 1 } } });
        fs.writeFileSync(chat, [
            JSON.stringify({ type: 'user', uuid: 'u1', sessionId: 'e', timestamp: '2026-11-28T10:00:00.000Z', cwd: ws, message: { role: 'user', content: 'edit both files' } }),
            edit('t1', inside, '2026-11-28T10:01:00.000Z'), edit('t2', inside, '2026-11-28T10:02:00.000Z'), edit('t3', outside, '2026-11-28T10:03:00.000Z'),
        ].join('\n') + '\n');
        const sessions: SessionRef[] = [{ assistant: 'claude', id: 'claude:edits', file: chat, size: fs.statSync(chat).size, mtimeMs: NOW }];
        const { m, p, panel } = await setup({ sessions, usage: new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false }) });
        m.workspace.workspaceFolders = [{ uri: m.Uri.file(ws) }];
        expect(await handleChatsMessage(p, { command: 'openFile', index: 0 })).toBe('ignored');
        await handleChatsMessage(p, { command: 'usage', period: 7 });
        const view = (posted(panel).at(-1) as Extract<HostMessage, { type: 'usage' }>).usage;
        expect(view.topFiles).toHaveLength(2);
        expect(view.topFiles[0]).toEqual({ path: 'src/a.ts', edits: 2, chats: 1, inWorkspace: true });
        expect(view.topFiles[1]).toMatchObject({ edits: 1, chats: 1, inWorkspace: false });
        expect(JSON.stringify(view)).not.toContain(inside);
        expect('topFilePaths' in view).toBe(false);
        expect(await handleChatsMessage(p, { command: 'openFile', index: 0 })).toBe('done');
        expect(m.calls.find((c) => c.name === 'workspace.openTextDocument')?.args[0]).toBe(m.Uri.file(inside).toString());
        const opened = m.calls.filter((c) => c.name === 'workspace.openTextDocument').length;
        expect(await handleChatsMessage(p, { command: 'openFile', index: 1 })).toBe('ignored');
        expect(await handleChatsMessage(p, { command: 'openFile', index: 7 })).toBe('ignored');
        expect(await handleChatsMessage(p, { command: 'openFile', index: -1 })).toBe('ignored');
        expect(m.calls.filter((c) => c.name === 'workspace.openTextDocument')).toHaveLength(opened);
    });
});

describe('progress on the host (PB-5, PB-7, PB-8)', () => {
    it('PB-T8 fillTitles: every titles post carries done and total; the last has done === total', async () => {
        const sessions: SessionRef[] = Array.from({ length: 250 }, (_, i) => ({ assistant: 'claude', id: `claude:${i}`, file: `/x/${i}`, size: 1, mtimeMs: i }));
        const posts: HostMessage[] = [];
        await fillTitles(sessions, (x) => posts.push(x), { aborted: false }, (r) => ({ title: `t${r.id}` }));
        const t = posts as Extract<HostMessage, { type: 'titles' }>[];
        expect(t).toHaveLength(Math.ceil(250 / TITLE_BATCH));
        expect(t.map((x) => x.total)).toEqual(t.map(() => 250));
        expect(t.map((x) => x.done)).toEqual(t.map((_, i) => Math.min((i + 1) * TITLE_BATCH, 250)));
        expect(t.at(-1)?.done).toBe(250);
    });

    it('PB-T9 exportMany: a notification with one report per chat; Cancel stops after the current chat', async () => {
        const n = Math.max(EXPORT_NOTIFY_COUNT, 5);
        const refs: SessionRef[] = Array.from({ length: n }, (_, i) => ({ assistant: 'claude', id: `claude:c${i}aaaaaaa`, file: FIXTURE, size: 2000, mtimeMs: i }));
        const run = async (cancelAfterReports?: number) => {
            const folder = tmpDir('lite-export-many-');
            const m = createVscodeMock({ openFolder: folder, cancelAfterReports });
            const d: Discovery = { roots: [{ assistant: 'claude', path: tmpDir('lite-store-'), exists: true, files: 1, bytes: 1 }], sessions: refs, editorDirs: [], claudeSubagents: [] };
            const r = await exportMany({ api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => d }, refs);
            return { r, m, files: fs.readdirSync(folder) };
        };
        const all = await run();
        expect(all.r).toMatchObject({ result: 'saved', count: n });
        expect(all.files).toHaveLength(n);
        expect(all.m.progressRuns).toHaveLength(1);
        expect(all.m.progressRuns[0].options).toMatchObject({ location: all.m.ProgressLocation.Notification, cancellable: true });
        expect(all.m.progressRuns[0].reports.map((x) => x.message)).toEqual(refs.map((_, i) => `Exporting ${i + 1} of ${n} chats`));
        expect(all.m.progressRuns[0].reports.reduce((a, x) => a + (x.increment ?? 0), 0)).toBeCloseTo(100, 6);

        const cut = await run(2);
        expect(cut.r.count).toBe(2);
        expect(cut.files).toHaveLength(2);
        const info = cut.m.calls.filter((c) => c.name === 'window.showInformationMessage').map((c) => String(c.args[0]));
        expect(info.some((x) => x.includes(`exported 2 of ${n} chats`) && x.endsWith('(cancelled)'))).toBe(true);

        // below the count: no notification
        const few = await (async () => {
            const folder = tmpDir('lite-export-few-');
            const m = createVscodeMock({ openFolder: folder });
            const d: Discovery = { roots: [], sessions: refs, editorDirs: [], claudeSubagents: [] };
            await exportMany({ api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => d }, refs.slice(0, EXPORT_NOTIFY_COUNT - 1));
            return m;
        })();
        expect(few.progressRuns).toHaveLength(0);
    });

    it('PB-T15 refresh posts busy on, then off, also when the listing fails', async () => {
        const { p, panel, deps } = await setup();
        const before = posted(panel).length;
        expect(await handleChatsMessage(p, { command: 'refresh' })).toBe('done');
        const busy = posted(panel).slice(before).filter((x) => x.type === 'busy');
        expect(busy).toEqual([{ type: 'busy', what: 'listing', on: true }, { type: 'busy', what: 'listing', on: false }]);
        deps.refresh = async () => { throw new Error('disk gone'); };
        const before2 = posted(panel).length;
        await expect(handleChatsMessage(p, { command: 'refresh' })).rejects.toThrow('disk gone');
        expect(posted(panel).slice(before2).filter((x) => x.type === 'busy')).toEqual([{ type: 'busy', what: 'listing', on: true }, { type: 'busy', what: 'listing', on: false }]);
    });
});
