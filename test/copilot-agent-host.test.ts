/** AH-T1…AH-T12: Copilot chats kept by VS Code's agent host (#411). Fixtures are synthetic. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import type { SessionRef } from '../src/model';
import { discoverAll, whereReportMarkdown } from '../src/locate';
import { agentHostRoot, findAgentHostSessions, isAgentHostFile, parseWorkspaceYaml } from '../src/locate/copilot-agent-host';
import { peekSession, readConversation } from '../src/read';
import { agentHostToConversation, parseAgentHostLines } from '../src/read/copilot-agent-host';
import { aggregateUsage } from '../src/usage/aggregate';
import { usageRefs } from '../src/usage/scan';
import { summarizeCopilot, summarizeCopilotAgentHost, summarizeFile, type UsageRef } from '../src/usage/summary';
import { UsageService } from '../src/usage/worker';
import { ChatsTreeProvider } from '../src/vscode/chats-tree';
import { LITE_TOOLS, registerLiteTools, type LiteTool } from '../src/vscode/lm-tools';
import { createVscodeMock } from './__mocks__/vscode';
import { FIXTURES, makeTmpHome, NOW_MS, tmpDir } from './helpers';

const ROOT = path.join(FIXTURES, 'agent-host', 'session-state');
const A1 = path.join(ROOT, 'a1', 'events.jsonl');
const A1_TEXT = fs.readFileSync(A1, 'utf8');
const NOT_FOR_LITE = /NOT FOR LITE/;
const REPLIES = ['Reading the file.', 'The login flow checks the token in auth.ts.', 'Renamed the helper.'];
const token = { isCancellationRequested: false };
const asApi = (m: unknown): typeof vscodeTypes => m as typeof vscodeTypes;
const textOf = (result: unknown): string => ((result as { content: { value: string }[] }).content.map((p) => p.value).join('\n'));

const a1Ref = (): UsageRef & SessionRef => {
    const st = fs.statSync(A1);
    return { assistant: 'copilot', id: 'copilot:a1', file: A1, size: st.size, mtimeMs: st.mtimeMs, project: 'login-app' };
};

/** Copies the fixture folder `name` into `<root>/<as>`. */
function copySession(root: string, name: string, as = name): void {
    fs.mkdirSync(path.join(root, as), { recursive: true });
    for (const f of fs.readdirSync(path.join(ROOT, name))) { fs.copyFileSync(path.join(ROOT, name, f), path.join(root, as, f)); }
}

describe('locate', () => {
    it('AH-T1 agentHostRoot: COPILOT_HOME, else ~/.copilot', () => {
        expect(agentHostRoot({ COPILOT_HOME: '/x' }, '/home/u')).toBe(path.join('/x', 'session-state'));
        expect(agentHostRoot({}, '/home/u')).toBe(path.join('/home/u', '.copilot', 'session-state'));
        expect(agentHostRoot({ COPILOT_HOME: '  ' }, '/home/u')).toBe(path.join('/home/u', '.copilot', 'session-state'));
    });

    it('AH-T2 findAgentHostSessions: a folder with events.jsonl is a chat; an empty folder is skipped; only workspace.yaml is read', () => {
        const root = tmpDir('lite-ah-');
        copySession(root, 'a1');
        fs.mkdirSync(path.join(root, 'e1'));
        fs.writeFileSync(path.join(root, 'e1', 'inuse.1.lock'), '');
        const reads: string[] = [];
        const { sessions, otherClients } = findAgentHostSessions(root, (f) => { reads.push(path.basename(f)); return fs.readFileSync(f, 'utf8'); });
        expect(otherClients).toBe(0);
        expect(sessions).toHaveLength(1);
        expect(sessions[0]).toMatchObject({ assistant: 'copilot', id: 'copilot:a1', project: 'login-app', editor: 'Code (agent host)' });
        expect(sessions[0].file).toBe(fs.realpathSync(path.join(root, 'a1', 'events.jsonl')));
        expect(reads).toEqual(['workspace.yaml']);
        expect(parseWorkspaceYaml('client_name: "vscode-agent-host"\ncwd: C:\\Users\\me\\repo\n')).toEqual({ clientName: 'vscode-agent-host', cwd: 'C:\\Users\\me\\repo', gitRoot: undefined });
    });

    it('AH-T3 findAgentHostSessions: a chat written by another client is not read, and is counted', () => {
        const root = tmpDir('lite-ah-');
        copySession(root, 'a1');
        copySession(root, 'c1');
        const { sessions, otherClients } = findAgentHostSessions(root);
        expect(sessions.map((s) => s.id)).toEqual(['copilot:a1']);
        expect(otherClients).toBe(1);
        // A folder whose workspace.yaml names no client (older folders) is read.
        const root2 = tmpDir('lite-ah-');
        copySession(root2, 'a1', 'old');
        fs.writeFileSync(path.join(root2, 'old', 'workspace.yaml'), 'id: old\ncwd: /home/test/old-repo\nuser_named: false\n');
        expect(findAgentHostSessions(root2).sessions.map((s) => [s.id, s.project])).toEqual([['copilot:old', 'old-repo']]);
    });

    it('AH-T4 isAgentHostFile: only <session-state>/<id>/events.jsonl', () => {
        expect(isAgentHostFile('/home/u/.copilot/session-state/a1/events.jsonl')).toBe(true);
        expect(isAgentHostFile('C:\\Users\\u\\.copilot\\session-state\\a1\\events.jsonl')).toBe(true);
        expect(isAgentHostFile('/home/u/.config/Code/User/workspaceStorage/h/chatSessions/x.jsonl')).toBe(false);
        expect(isAgentHostFile('/home/u/other/a1/events.jsonl')).toBe(false);
    });
});

describe('read', () => {
    it('AH-T5 parseAgentHostLines: known records kept, other types skipped, a bad line counted, no throw', () => {
        const { records, bad, skipped } = parseAgentHostLines(A1_TEXT);
        expect(bad).toBe(1);
        expect(skipped).toBe(3); // hook.start, session.usage_checkpoint, session.shutdown
        expect(records).toHaveLength(17);
        expect(parseAgentHostLines('').records).toEqual([]);
    });

    it('AH-T6 agentHostToConversation: user and assistant turns in order, tools, title, start; nothing else of the file', () => {
        const c = agentHostToConversation(parseAgentHostLines(A1_TEXT).records, a1Ref());
        expect(c.title).toBe('Explain the login flow in auth.ts');
        expect(c.startedAt).toBe('2026-11-20T10:00:00.000Z');
        expect(c.project).toBe('login-app');
        expect(c.turns.map((t) => [t.role, t.text, t.tools ?? []])).toEqual([
            ['user', 'Explain the login flow in auth.ts', []],
            ['assistant', 'Reading the file.\nThe login flow checks the token in auth.ts.', ['view']],
            ['user', 'Rename the helper in auth.ts', []],
            ['assistant', 'Renamed the helper.', ['edit']],
        ]);
        expect(JSON.stringify(c)).not.toMatch(NOT_FOR_LITE);
    });

    it('AH-T11 readConversation and peekSession go to the agent-host reader', async () => {
        const ref = a1Ref();
        const c = await readConversation(ref);
        expect(c.turns).toHaveLength(4);
        expect(c.title).toBe('Explain the login flow in auth.ts');
        expect(peekSession(ref)).toEqual({ title: 'Explain the login flow in auth.ts' });
    });
});

describe('usage', () => {
    it('AH-T7 summarizeCopilotAgentHost: prompts, requests and tokens per type and model; tool calls; edits; totals not added twice', () => {
        const s = summarizeCopilotAgentHost(a1Ref());
        const sum = (k: 'prompts' | 'requests' | 'toolCalls'): number => s.hours.reduce((a, r) => a + r[k], 0);
        expect(sum('prompts')).toBe(2);
        expect(sum('requests')).toBe(3);
        expect(sum('toolCalls')).toBe(2);
        const byModel = (m: string) => s.hours.filter((r) => r.model === m).reduce((a, r) => ({
            input: a.input + r.input, output: a.output + r.output, cacheRead: a.cacheRead + r.cacheRead, cacheWrite: a.cacheWrite + r.cacheWrite,
        }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
        expect(byModel('m-alpha')).toEqual({ input: 2500, output: 130, cacheRead: 1800, cacheWrite: 0 });
        expect(byModel('m-beta')).toEqual({ input: 2000, output: 120, cacheRead: 0, cacheWrite: 300 });
        expect(s.hours.map((r) => `${r.hour}|${r.model}`)).toEqual(['2026-11-20T10|', '2026-11-20T10|m-alpha', '2026-11-20T11|', '2026-11-20T11|m-beta']);
        expect(Object.keys(s.tools).sort()).toEqual(['2026-11-20T10|view', '2026-11-20T11|edit']);
        expect(Object.keys(s.edits)).toHaveLength(1);
        expect(Object.keys(s.edits)[0]).toMatch(/auth\.ts$/);
        expect(JSON.stringify(s)).not.toMatch(NOT_FOR_LITE);
    });

    it('AH-T8 summarizeCopilotAgentHost: AI credits = totalNanoAiu / 1e9 per usage record', () => {
        const s = summarizeCopilotAgentHost(a1Ref());
        const credits = s.hours.reduce((a, r) => a + (r.credits ?? 0), 0);
        expect(credits).toBeCloseTo(0.1, 10);
        expect(s.hours.reduce((a, r) => a + r.creditRequests, 0)).toBe(3);
        expect(s.hours.filter((r) => r.model === '').every((r) => r.credits === null)).toBe(true);
    });

    it('AH-T12 summarizeFile: an agent-host file goes to summarizeCopilotAgentHost, a chatSessions file still to summarizeCopilot', () => {
        const ref = a1Ref();
        expect(summarizeFile(ref).hours).toEqual(summarizeCopilotAgentHost(ref).hours);
        const chat = path.join(FIXTURES, 'copilot-credits.jsonl');
        const cref: UsageRef = { assistant: 'copilot', id: 'copilot:cc', file: chat, size: fs.statSync(chat).size, mtimeMs: 0 };
        expect(summarizeFile(cref).hours).toEqual(summarizeCopilot(cref).hours);
        expect(summarizeFile(cref).hours.some((r) => r.requests > 0)).toBe(true);
    });
});

describe('discoverAll and the Copilot tools', () => {
    it('AH-T9 discoverAll: agent-host chats listed with their root row; a chat also in chatSessions keeps that copy', async () => {
        const h = makeTmpHome();
        const root = path.join(h.home, '.copilot', 'session-state');
        copySession(root, 'a1');
        copySession(root, 'c1');
        copySession(root, 'a1', 'bbbb2222'); // the same id as the chatSessions fixture bbbb2222.jsonl
        const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
        const dup = d.sessions.filter((s) => s.id === 'copilot:bbbb2222');
        expect(dup).toHaveLength(1);
        expect(isAgentHostFile(dup[0].file)).toBe(false);
        expect(d.sessions.filter((s) => s.id === 'copilot:a1')).toHaveLength(1);
        const row = d.roots.find((r) => r.editor === 'Code (agent host)');
        expect(row).toMatchObject({ assistant: 'copilot', path: root, exists: true, files: 1, otherClients: 1 });
        const md = whereReportMarkdown(d);
        expect(md).toContain('~/.copilot/session-state/<id>/events.jsonl');
        expect(md).toContain('1 chat in the agent-host folder came from another Copilot client, not VS Code, and is not read.');
        // A home without the folder: the row says not found.
        const bare = await discoverAll({ platform: 'linux', home: makeTmpHome().home, env: {} });
        expect(bare.roots.find((r) => r.editor === 'Code (agent host)')).toMatchObject({ exists: false, files: 0 });
    });

    it('AH-T10 #liteUsage counts the agent-host prompts, #liteChats finds the chat, no reply text in any result', async () => {
        const h = makeTmpHome();
        copySession(path.join(h.home, '.copilot', 'session-state'), 'a1');
        const d = await discoverAll({ platform: 'linux', home: h.home, env: {} });
        const usage = new UsageService({ storageDir: tmpDir('lite-usage-'), cacheEnabled: () => false });
        const prompts = async (refs: UsageRef[]): Promise<number> => aggregateUsage((await usage.summaries(refs, undefined, { quiet: true })).files, { period: 'today', now: NOW_MS, assistants: ['copilot'] }).tiles.prompts;
        const withA1 = await prompts(usageRefs(d));
        const withoutA1 = await prompts(usageRefs(d).filter((r) => r.id !== 'copilot:a1'));
        expect(withA1 - withoutA1).toBe(2);

        const tree = new ChatsTreeProvider(asApi(createVscodeMock()));
        tree.setSessions(d.sessions);
        const m = createVscodeMock({ lm: true });
        registerLiteTools(asApi(m), {
            usage, refs: async () => usageRefs(d), current: async () => d,
            titleOf: (r) => tree.titleOf(r), labelOf: (r) => tree.labelOf(r), now: () => NOW_MS,
        });
        const call = async (name: string, input: Record<string, unknown>): Promise<string> => textOf(await (m.lmTools.get(name) as unknown as LiteTool).invoke({ input }, token));
        const outputs = [
            await call(LITE_TOOLS.usage, { period: 'today', assistant: 'copilot' }),
            await call(LITE_TOOLS.credits, {}),
            await call(LITE_TOOLS.findChats, { query: 'login flow' }),
        ];
        expect(outputs[0]).toContain(`Copilot: ${withA1} prompt`);
        expect(outputs[2]).toContain('title "Explain the login flow in auth.ts"');
        expect(outputs[2]).toContain('project "login-app"');
        for (const out of outputs) {
            for (const r of REPLIES) { expect(out).not.toContain(r); }
            expect(out).not.toMatch(NOT_FOR_LITE);
        }
    });
});
