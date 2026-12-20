/** LT-1…LT-3: no secret leaves Axyome Lite in an export, a file name, a list, the dashboard or a tool result. Fake secrets, built at run time. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { runCli, type CliIo } from '../src/cli';
import type { Conversation, SessionRef } from '../src/model';
import { renderConversationMarkdown } from '../src/render/markdown';
import { redactForExport } from '../src/render/redact';
import { exportChat } from '../src/vscode/actions';
import { fillTitles, sessionRows } from '../src/vscode/chats-panel';
import type { HostMessage } from '../src/vscode/chats-protocol';
import { matchChats } from '../src/vscode/lm-tools';
import { ConversationDocumentProvider } from '../src/vscode/preview';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { NOW_MS, tmpDir } from './helpers';

/** A GitHub token stuck to a word: the older rules missed it. */
const KEY = 'gh' + 'p_' + 'A1b2C3d4'.repeat(4) + 'E5f6';
const TITLE = `Deploy with x${KEY} today`;

interface Corpus {
    SECRET_CASES: readonly { kind: string; shape: string; text: string; secret: string }[];
    HARMLESS: readonly string[];
    leaks(out: string, secret: string): boolean;
}
// The corpus of 46 fake secrets exists only in the private source tree, not in the public repository.
const CORPUS = path.join(__dirname, '..', '..', 'mem-ag-basic', 'src', '__tests__', 'fixtures', 'secret-corpus.ts');

const chat = (text: string): Conversation => ({
    assistant: 'claude', id: 'claude:x', title: text, file: '/x.jsonl', project: 'demo',
    turns: [{ role: 'user', text }, { role: 'assistant', text: `Done.\n\n${text}` }],
});

/** A home with one Claude Code chat whose first prompt, and so its title, holds the key. */
function homeWithKey(prompt = TITLE): { home: string; file: string } {
    const home = tmpDir('lite-key-');
    const id = '22222222-2222-4222-8222-222222222222';
    const file = path.join(home, '.claude', 'projects', '-home-test-demo', `${id}.jsonl`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const base = { sessionId: id, cwd: '/home/test/demo', version: '2.1.0', entrypoint: 'cli', userType: 'external', timestamp: new Date(NOW_MS - 3_600_000).toISOString() };
    const lines = [
        { ...base, type: 'user', uuid: 'u-1', parentUuid: null, message: { role: 'user', content: prompt } },
        { ...base, type: 'assistant', uuid: 'a-1', parentUuid: 'u-1', requestId: 'req-1', message: { id: 'm-1', role: 'assistant', model: 'claude-x', content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
    ];
    fs.writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
    return { home, file };
}

async function cli(home: string, ...argv: string[]): Promise<string> {
    let out = '';
    const io: CliIo = { out: (s: string) => { out += s; }, err: () => undefined, discover: { platform: 'linux', env: {}, home }, now: NOW_MS } as CliIo;
    expect(await runCli(argv, io)).toBe(0);
    return out;
}

describe('secrets in what Lite writes and shows', () => {
    it.skipIf(!fs.existsSync(CORPUS))('LT-1 0 of 46 fake secrets survive a Markdown export; ordinary text is not changed by the new rules', async () => {
        const c = (await import(CORPUS)) as Corpus;
        expect(c.SECRET_CASES).toHaveLength(46);
        const leaked = c.SECRET_CASES.filter((s) => c.leaks(renderConversationMarkdown(chat(s.text), { redact: true, footer: true }), s.secret)).map((s) => `${s.kind} ${s.shape}`);
        expect(leaked).toEqual([]);
        // Control: without redaction every one of them is in the file.
        expect(c.SECRET_CASES.filter((s) => c.leaks(renderConversationMarkdown(chat(s.text), { redact: false, footer: true }), s.secret))).toHaveLength(46);
        expect(redactForExport('Refactor the parser and keep the 12 tests green.')).toBe('Refactor the parser and keep the 12 tests green.');
    });

    it.each([[true, false], [false, true]])('LT-2 the suggested file name follows the redaction setting (%s)', async (redact, visible) => {
        const { file } = homeWithKey();
        const out = tmpDir('lite-out-');
        const m = createVscodeMock({ saveTarget: path.join(out, 'chat.md'), config: { 'axyomeLite.export.redactSecrets': redact } });
        (m.workspace as unknown as { workspaceFolders: unknown }).workspaceFolders = [{ uri: m.Uri.file(out) }];
        const ref: SessionRef = { assistant: 'claude', id: 'claude:x', file, size: fs.statSync(file).size, mtimeMs: 1 };
        const deps = { api: m as unknown as typeof vscodeTypes, docs: new ConversationDocumentProvider(), globalState: createMemento() as unknown as vscodeTypes.Memento, current: async () => ({ roots: [], sessions: [ref], editorDirs: [], claudeSubagents: [] }) };
        expect(await exportChat(deps, ref)).toBe('saved');
        const asked = m.calls.find((x) => x.name === 'window.showSaveDialog')?.args[0] as { defaultUri: { fsPath: string } };
        const name = path.basename(asked.defaultUri.fsPath);
        expect(name.startsWith('Deploy with x')).toBe(true);
        expect(name.includes(KEY)).toBe(visible);
        expect(fs.readFileSync(path.join(out, 'chat.md'), 'utf8').includes(KEY)).toBe(visible);
    });

    it('LT-3 list, list --json, stats and usage hide the key in a title; only list --no-redact shows it', async () => {
        const { home } = homeWithKey();
        for (const argv of [['list'], ['list', '--json'], ['stats'], ['stats', '--json'], ['usage', '--all', '--json']]) {
            const out = await cli(home, ...argv);
            expect(out.includes('Deploy with x[REDACTED] today'), argv.join(' ')).toBe(true);
            expect(out.includes(KEY), argv.join(' ')).toBe(false);
        }
        expect((await cli(home, 'list', '--no-redact')).includes(KEY)).toBe(true);
        expect((await cli(home, 'list', '--json', '--no-redact')).includes(KEY)).toBe(true);
    });

    it('LT-3b a key cut in half by a long title does not leave its first half', async () => {
        const { home } = homeWithKey(`Please deploy the preview of this branch to the test server with x${KEY}`);
        const out = await cli(home, 'list');
        expect(out).toContain('to the test server');
        expect(out).toContain('[REDACTED]…');
        expect(out.includes(KEY.slice(0, 10))).toBe(false);
    });

    it('LT-3c the dashboard rows, the titles sent later and the Copilot tool hide the key', async () => {
        const ref: SessionRef = { assistant: 'codex', id: 'codex:a', file: '/a', size: 1, mtimeMs: 1, title: TITLE };
        const hidden = 'Deploy with x[REDACTED] today';
        expect(sessionRows([ref])[0].title).toBe(hidden);
        expect(sessionRows([ref], false)[0].title).toBe(TITLE);
        const posts: HostMessage[] = [];
        await fillTitles([{ ...ref, title: undefined }], (x) => posts.push(x), { aborted: false }, () => ({ title: TITLE }), true);
        expect(posts[0]).toMatchObject({ type: 'titles', titles: { 'codex:a': hidden } });
        expect(matchChats([ref], () => TITLE, () => ({ title: TITLE }), 'deploy').map((x) => x.title)).toEqual([hidden]);
    });
});
