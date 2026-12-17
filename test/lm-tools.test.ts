/** LT-T1…LT-T12: the Copilot agent-mode tools (usage, credits this month, find a chat), with the recording vscode mock. */
import * as fs from 'fs';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { activate } from '../src/extension';
import type { SessionRef } from '../src/model';
import { discoverAll } from '../src/locate';
import { readConversation } from '../src/read';
import { aggregateUsage } from '../src/usage/aggregate';
import { usageRefs } from '../src/usage/scan';
import type { FileSummary, HourRow } from '../src/usage/summary';
import { UsageService, type UsageScan } from '../src/usage/worker';
import { ChatsTreeProvider } from '../src/vscode/chats-tree';
import {
    chatIdOfUri, creditsFmt, creditsText, findChatsText, LITE_TOOLS, matchChats, NO_CREDITS, openLink, registerLiteTools, usageToolText, XM_HANDOFF,
    type ChatMatch, type LiteTool, type LiteToolDeps,
} from '../src/vscode/lm-tools';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { makeTmpHome, NOW_MS, tmpDir } from './helpers';

type Api = typeof vscodeTypes;
const asApi = (m: unknown): Api => m as Api;
const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const token = { isCancellationRequested: false };

const row = (hour: string, over: Partial<HourRow>): HourRow => ({ hour, model: '', prompts: 0, requests: 0, toolCalls: 0, toolErrors: null, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, credits: null, creditRequests: 0, ...over });
const summaryOf = (assistant: FileSummary['assistant'], hours: HourRow[], over: Partial<FileSummary> = {}): FileSummary => ({ v: 2, assistant, id: `${assistant}:s`, file: `/x/${assistant}`, size: 1, mtimeMs: 0, headHash: '', headLen: 0, offset: 0, hours, tools: {}, edits: {}, ...over });
const scanOf = (files: FileSummary[]): UsageScan => ({ files, read: 0, fromCache: files.length, savedAt: 0, aborted: false });

/** Copilot 12 prompts / 40,000 tokens / 3.5 credits and Claude Code 5 prompts / 90,000 tokens, today (UTC). */
const TODAY_FILES: FileSummary[] = [
    summaryOf('copilot', [row('2026-11-20T11', { model: 'gpt-test', prompts: 12, requests: 6, toolCalls: 2, input: 30_000, output: 10_000, credits: 3.5, creditRequests: 6 })]),
    summaryOf('claude', [row('2026-11-20T10', { model: 'claude-test', prompts: 5, requests: 5, toolCalls: 1, input: 60_000, output: 30_000 })]),
];
const codexAt = (pct: number): FileSummary => ({
    ...summaryOf('codex', [row('2026-11-20T11', { model: 'gpt-codex', prompts: 3, requests: 3, input: 1000, output: 500 })]),
    codexLimits: { at: '2026-11-20T11:00:00.000Z', windows: [{ minutes: 300, usedPercent: 72.4, resetsAt: '2026-11-20T14:00:00.000Z' }, { minutes: 10_080, usedPercent: 10, resetsAt: '2026-11-25T00:00:00.000Z' }] },
});

function deps(over: Partial<LiteToolDeps> & { files?: FileSummary[]; sessions?: SessionRef[]; titles?: Record<string, string> } = {}): LiteToolDeps {
    const files = over.files ?? TODAY_FILES;
    const sessions = over.sessions ?? [];
    return {
        usage: { summaries: async () => scanOf(files) },
        refs: async () => [],
        current: async () => ({ sessions }),
        titleOf: (r) => over.titles?.[r.id],
        labelOf: (r) => ({ title: over.titles?.[r.id] }),
        now: () => NOW,
        offsetMin: 0,
        ...over,
    };
}

const ref = (id: string, mtimeMs: number, project?: string, assistant: SessionRef['assistant'] = 'copilot'): SessionRef => ({ assistant, id, file: `/x/${id}`, size: 1, mtimeMs, project });
const textOf = (result: unknown): string => ((result as { content: { value: string }[] }).content.map((p) => p.value).join('\n'));

describe('registerLiteTools', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('LT-T1 registers the three tools with the names of package.json, through activate() too', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { contributes: { languageModelTools: { name: string; toolReferenceName: string; inputSchema: unknown }[] }; keywords: string[] };
        const manifest = pkg.contributes.languageModelTools.map((t) => t.name);
        expect(manifest).toEqual(Object.values(LITE_TOOLS));
        expect(pkg.contributes.languageModelTools.map((t) => t.toolReferenceName)).toEqual(['liteUsage', 'liteCredits', 'liteChats']);
        expect(pkg.keywords).toEqual(expect.arrayContaining(['language-model-tools', 'tools']));

        const m = createVscodeMock({ lm: true });
        const ds = registerLiteTools(asApi(m), deps());
        expect(ds).toHaveLength(3);
        expect([...m.lmTools.keys()]).toEqual(manifest);

        // activate() registers them when VS Code has the API, and its subscriptions release them.
        vi.useFakeTimers();
        const a = createVscodeMock({ lm: true });
        const c = { subscriptions: [] as { dispose(): void }[], globalState: createMemento(), globalStorageUri: { fsPath: tmpDir() } };
        activate(c as unknown as vscodeTypes.ExtensionContext, asApi(a));
        expect([...a.lmTools.keys()]).toEqual(manifest);
        for (const s of c.subscriptions) { s.dispose(); }
        expect(a.lmTools.size).toBe(0);
    });

    it('LT-T2 VS Code without vscode.lm (1.90): no tool, no throw, activation as before', () => {
        vi.useFakeTimers();
        const m = createVscodeMock();
        expect(registerLiteTools(asApi(m), deps())).toEqual([]);
        const c = { subscriptions: [] as { dispose(): void }[], globalState: createMemento(), globalStorageUri: { fsPath: tmpDir() } };
        expect(() => activate(c as unknown as vscodeTypes.ExtensionContext, asApi(m))).not.toThrow();
        expect(m.calls.some((x) => x.name === 'lm.registerTool')).toBe(false);
        for (const s of c.subscriptions) { s.dispose(); }
    });
});

describe('usageText', () => {
    it('LT-T3 one line per assistant with its figures, and the period label', async () => {
        const t = await usageToolText(deps(), {});
        expect(t.split('\n')[0]).toBe('Axyome Lite usage, today:');
        expect(t).toContain('- Copilot: 12 prompts · 40,000 tokens · 3.5 AI credits · 6 requests · 2 tool calls');
        expect(t).toContain('- Claude Code: 5 prompts · 90,000 tokens · 5 requests · 1 tool call');
        expect(t).toContain('- Codex: no chats on this computer');
        expect(t).toContain('read from the chat files on this computer');
        // Same figures as the dashboard's tiles for the same period and assistant.
        const tiles = aggregateUsage(TODAY_FILES, { period: 'today', now: NOW, assistants: ['copilot'], offsetMin: 0 }).tiles;
        expect([tiles.prompts, tiles.tokens, tiles.credits]).toEqual([12, 40_000, 3.5]);
        // "7" gives the 7-day label; an unknown period falls back to today.
        expect((await usageToolText(deps(), { period: '7' })).split('\n')[0]).toBe('Axyome Lite usage, last 7 days:');
        expect((await usageToolText(deps(), { period: 'year' })).split('\n')[0]).toBe('Axyome Lite usage, today:');
    });

    it('LT-T4 assistant codex: only Codex, with the live window, its percentage and its reset time', async () => {
        const t = await usageToolText(deps({ files: [...TODAY_FILES, codexAt(72)] }), { assistant: 'codex' });
        expect(t).toContain('- Codex: 3 prompts · 1,500 tokens · 3 requests · 0 tool calls · limit 72 % used (5-hour window), resets 2026-11-20 14:00 UTC');
        expect(t).not.toContain('Copilot:');
        expect(t).not.toContain('Claude Code:');
    });
});

describe('creditsText', () => {
    it('LT-T5 credits per day this month, total = sum (the dashboard figure), the day with the most', () => {
        const files = [summaryOf('copilot', [
            row('2026-10-30T10', { prompts: 1, credits: 9, creditRequests: 1 }), // last month: not counted
            row('2026-11-03T10', { prompts: 1, credits: 1.5, creditRequests: 1 }),
            row('2026-11-10T10', { prompts: 1, credits: 4, creditRequests: 1 }),
            row('2026-11-20T09', { prompts: 1, credits: 2, creditRequests: 1 }),
        ])];
        const data = aggregateUsage(files, { period: 'today', now: NOW, offsetMin: 0 });
        const t = creditsText(data);
        const dayLines = t.split('\n').filter((l) => /^- \d{4}-\d\d-\d\d: /.test(l));
        expect(dayLines).toEqual(['- 2026-11-03: 1.5', '- 2026-11-10: 4.0', '- 2026-11-20: 2.0']);
        // The Limits tab shows `credits(sum of creditsMonth)`, one decimal: the same total.
        expect(creditsFmt(data.creditsMonth.reduce((s, d) => s + d.credits, 0))).toBe('7.5');
        expect(t).toContain('Total this month: 7.5 credits. Most in one day: 2026-11-10 (4.0).');
    });

    it('LT-T6 no credits this month: the one sentence', () => {
        expect(creditsText({ creditsMonth: [] })).toBe(NO_CREDITS);
        expect(NO_CREDITS).toContain('No Copilot credits recorded this month');
    });
});

describe('matchChats', () => {
    const titles: Record<string, string> = { 'copilot:a': 'Fix login bug', 'copilot:b': 'Login page', 'copilot:c': 'Login form', 'copilot:d': 'bug in the parser' };
    const sessions = [ref('copilot:a', 1, 'web'), ref('copilot:b', 3, 'bug-tracker'), ref('copilot:c', 4, 'api'), ref('copilot:d', 2, 'web')];
    const t = (r: SessionRef): string | undefined => titles[r.id];
    const l = (r: SessionRef): { title?: string } => ({ title: titles[r.id] });

    it('LT-T7 every word in title + project, any case, newest first', () => {
        expect(matchChats(sessions, t, l, 'LOGIN bug').map((m) => m.ref.id)).toEqual(['copilot:b', 'copilot:a']);
        expect(matchChats(sessions, t, l, 'login', 'claude')).toEqual([]);
    });

    it('LT-T8 pattern characters are plain text', () => {
        const odd = [ref('copilot:x', 1), ref('copilot:y', 2)];
        const tt: Record<string, string> = { 'copilot:x': 'why does a.*( fail', 'copilot:y': 'abc' };
        expect(() => matchChats(odd, (r) => tt[r.id], (r) => ({ title: tt[r.id] }), 'a.*(')).not.toThrow();
        expect(matchChats(odd, (r) => tt[r.id], (r) => ({ title: tt[r.id] }), 'a.*(').map((m) => m.ref.id)).toEqual(['copilot:x']);
    });
});

describe('chatIdOfUri', () => {
    it('LT-T9b reads the chat ID back from an open link whose path VS Code decoded; any other link gives none', () => {
        for (const id of ['claude:s0', 'copilot:a b/c%d', 'codex:x?y#z&w']) {
            const link = openLink(id);
            const encoded = link.slice('vscode://axyome-ai.axyome-lite'.length);
            expect(encoded).not.toMatch(/[ ?#&]/);
            expect(chatIdOfUri({ path: decodeURIComponent(encoded) })).toBe(id);
        }
        expect(chatIdOfUri({ path: '/open/' })).toBeUndefined();
        expect(chatIdOfUri({ path: '/other/claude:s0' })).toBeUndefined();
        expect(chatIdOfUri({ path: '' })).toBeUndefined();
    });
});

describe('findChatsText', () => {
    it('LT-T9 at most 20 rows whatever the limit, each with its open link', () => {
        const rows: ChatMatch[] = Array.from({ length: 30 }, (_, i) => ({ ref: ref(`claude:s${i}`, 1_700_000_000_000 - i, 'repo', 'claude'), title: `Chat ${i}`, project: 'repo' }));
        const t = findChatsText(rows, 'chat', 50);
        const listed = t.split('\n').filter((x) => /^\d+\. /.test(x));
        expect(listed).toHaveLength(20);
        listed.forEach((x, i) => { expect(x).toContain(openLink(`claude:s${i}`)); });
        expect(openLink('claude:s0')).toBe('vscode://axyome-ai.axyome-lite/open/claude%3As0');
        expect(findChatsText(rows, 'chat', 1, 'vscode-insiders')).toContain('open: vscode-insiders://axyome-ai.axyome-lite/open/claude%3As0');
        expect(t).toContain('(20 of 30)');
        expect(findChatsText(rows, 'chat', undefined).split('\n').filter((x) => /^\d+\. /.test(x))).toHaveLength(10);
    });

    it('LT-T10 no match: the Axyome XM hand-off sentence', () => {
        const t = findChatsText([], 'kubernetes', 10);
        expect(t).toContain('No chat title or project matches "kubernetes"');
        expect(t).toContain(XM_HANDOFF);
        expect(t).toContain('Search all chats (Axyome XM)');
    });
});

describe('invoke', () => {
    it('LT-T11 a scan that fails gives the one-line text, never a throw', async () => {
        const m = createVscodeMock({ lm: true });
        const failing = deps({ usage: { summaries: async () => { throw new Error('disk gone'); } } });
        registerLiteTools(asApi(m), failing);
        for (const name of [LITE_TOOLS.usage, LITE_TOOLS.credits]) {
            const tool = m.lmTools.get(name) as unknown as LiteTool;
            expect(tool.prepareInvocation({ input: {} }, token).invocationMessage).toMatch(/Axyome Lite/);
            const t = textOf(await tool.invoke({ input: {} }, token));
            expect(t).toBe('Axyome Lite could not read the usage figures (disk gone). The dashboard shows the same figures: command Axyome Lite: My chats.');
        }
        // A cancelled call returns an empty result.
        const cancelled = await (m.lmTools.get(LITE_TOOLS.usage) as unknown as LiteTool).invoke({ input: {} }, { isCancellationRequested: true });
        expect((cancelled as { content: unknown[] }).content).toEqual([]);
    });

    it('LT-T12 on real chat files: no assistant reply text in any tool result, only counts, titles and projects', async () => {
        const h = makeTmpHome();
        const SENTINEL = 'SENTINEL-REPLY-7f3a1c the token check is in auth.ts';
        const id = 'eeee5555-0000-4000-8000-000000000000';
        const at = new Date(NOW_MS - 3_600_000).toISOString();
        const base = { sessionId: id, cwd: '/home/test/login-app', version: '2.1.0', entrypoint: 'claude-vscode', userType: 'external' };
        const lines = [
            { ...base, type: 'user', uuid: 'u-1', parentUuid: null, timestamp: at, message: { role: 'user', content: 'Fix login bug' } },
            { ...base, type: 'assistant', uuid: 'a-1', parentUuid: 'u-1', requestId: 'req_9', timestamp: at, message: { role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: SENTINEL }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
        ];
        const file = path.join(h.claudeRoot, '-home-test-login-app', `${id}.jsonl`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join('\n') + '\n');

        const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
        const tree = new ChatsTreeProvider(asApi(createVscodeMock()));
        tree.setSessions(d.sessions);
        const usage = new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false });
        const m = createVscodeMock({ lm: true });
        registerLiteTools(asApi(m), {
            usage, refs: async () => usageRefs(d), current: async () => d,
            titleOf: (r) => tree.titleOf(r), labelOf: (r) => tree.labelOf(r), now: () => NOW_MS,
        });
        const call = async (name: string, input: Record<string, unknown>): Promise<string> => textOf(await (m.lmTools.get(name) as unknown as LiteTool).invoke({ input }, token));
        const outputs = [
            await call(LITE_TOOLS.usage, { period: '30' }),
            await call(LITE_TOOLS.credits, {}),
            await call(LITE_TOOLS.findChats, { query: '', limit: 20 }),
            await call(LITE_TOOLS.findChats, { query: 'login' }),
        ];
        // Positive controls: the tools did read the chats.
        expect(outputs[0]).toMatch(/- Claude Code: [1-9]\d* prompts?/);
        expect(outputs[3]).toContain('title "Fix login bug"');
        expect(outputs[3]).toContain(openLink(`claude:${id}`));
        // No reply text of any chat on this home, the sentinel included.
        const replies: string[] = [];
        for (const s of d.sessions) {
            for (const turn of (await readConversation(s)).turns) {
                if (turn.role === 'assistant' && turn.text.trim().length >= 12) { replies.push(turn.text.trim()); }
            }
        }
        expect(replies).toContain(SENTINEL);
        for (const out of outputs) {
            for (const r of replies) { expect(out).not.toContain(r); }
            expect(out).not.toContain('SENTINEL-REPLY');
        }
    });
});
