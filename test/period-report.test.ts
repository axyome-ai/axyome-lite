/** RP-1…RP-3: "Export report" (LD-9): the period's tables as Markdown, counts only. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_LABEL } from '../src/model';
import { renderPeriodReport } from '../src/report/period-report';
import { groupDigits } from '../src/render/wrapped-svg';
import { aggregateUsage } from '../src/usage/aggregate';
import { summarizeFile, type FileSummary, type UsageRef } from '../src/usage/summary';
import { FIXTURES } from './helpers';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const AT = '2026-11-20T12:00:00.000Z';
function summary(assistant: UsageRef['assistant'], name: string, id: string, project?: string): FileSummary {
    const file = path.join(FIXTURES, name);
    const st = fs.statSync(file);
    return summarizeFile({ assistant, id, file, size: st.size, mtimeMs: st.mtimeMs, project });
}
const three = (): FileSummary[] => [
    summary('claude', 'claude-tools.jsonl', 'claude:tools', 'tools-repo'),
    summary('codex', 'codex-rate-limits.jsonl', 'codex:limits'),
    summary('copilot', 'copilot-credits.jsonl', 'copilot:credits', 'demo-workspace'),
];
const ALL: [UsageRef['assistant'], string][] = [
    ['claude', 'claude-session.jsonl'], ['claude', 'claude-tools.jsonl'], ['claude', 'claude-usage-dup.jsonl'], ['claude', 'claude-edits.jsonl'],
    ['codex', 'codex-rollout.jsonl'], ['codex', 'codex-rate-limits.jsonl'], ['codex', 'codex-patch.jsonl'],
    ['copilot', 'copilot-credits.jsonl'], ['copilot', 'copilot-legacy.json'], ['copilot', 'copilot-session.jsonl'], ['copilot', 'copilot-edits.jsonl'],
];

describe('renderPeriodReport', () => {
    it('RP-1 7 days: the summary, assistants, models and tools tables equal aggregateUsage', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        const md = renderPeriodReport(u, { generatedAt: AT });
        const lines = md.split('\n');
        expect(lines[0]).toBe('# AI coding usage: Last 7 days');
        expect(md).toContain('assistants: Copilot, Claude Code, Codex');
        expect(lines).toContain(`| Prompts | ${groupDigits(u.tiles.prompts)} | new |`);
        expect(lines).toContain(`| Tool calls | ${groupDigits(u.tiles.toolCalls)} | new |`);
        expect(lines).toContain(`| Tokens | ${groupDigits(u.tiles.tokens)} | new |`);
        expect(lines).toContain('| Copilot credits | 3.75 | new |');
        for (const a of ['claude', 'codex', 'copilot'] as const) {
            const s = u.byAssistant[a];
            expect(s).not.toBeNull();
            if (!s) { continue; }
            expect(lines).toContain(`| ${ASSISTANT_LABEL[a]} | ${groupDigits(s.requests)} | ${groupDigits(s.input)} | ${groupDigits(s.output)} | ${groupDigits(s.cacheRead)} | ${groupDigits(s.cacheWrite)} | ${groupDigits(s.total)} |`);
        }
        expect(u.models.length).toBeGreaterThan(2);
        for (const m of u.models) {
            expect(lines.some((l) => l.startsWith(`| ${ASSISTANT_LABEL[m.assistant]} | ${m.model} | ${groupDigits(m.requests)} | ${groupDigits(m.total)} |`)), m.model).toBe(true);
        }
        for (const t of u.tools) {
            expect(lines.some((l) => l.startsWith(`| ${ASSISTANT_LABEL[t.assistant]} | ${t.name} | ${groupDigits(t.calls)} |`)), t.name).toBe(true);
        }
        expect(md).toContain('## Codex limits');
        expect(md).toContain('made 2026-11-20 12:00 UTC');
    });

    it('RP-2 no project name unless asked; then the project table', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        const names = u.projects.map((p) => p.project);
        expect(names).toEqual(expect.arrayContaining(['tools-repo', 'demo-workspace', 'limits-repo']));
        const without = renderPeriodReport(u, { generatedAt: AT });
        expect(without).not.toContain('## Projects');
        for (const n of names) { expect(without, n).not.toContain(n); }
        const withP = renderPeriodReport(u, { generatedAt: AT, includeProjects: true });
        expect(withP).toContain('## Projects');
        for (const p of u.projects) { expect(withP).toContain(`| ${p.project} | ${groupDigits(p.chats)} | ${groupDigits(p.prompts)} | ${groupDigits(p.tokens)} |`); }
    });

    it('RP-3 every fixture: no chat title, no chat text, no file path', () => {
        const files = ALL.map(([a, name], i) => summary(a, name, `${a}:${i}`));
        const u = aggregateUsage(files, { period: 'all', now: NOW, offsetMin: 0, titleOf: (id) => `Secret title ${id}`, workspaceFolders: ['/home/test/edit-repo'], home: '/home/test' });
        expect(u.topChats.length).toBeGreaterThan(0);
        expect(u.topFiles.length).toBeGreaterThan(0);
        const md = renderPeriodReport(u, { generatedAt: AT });
        const banned = [
            'Secret title', '/home/test', 'parser.ts', 'utils.ts', 'app.ts', 'theme.css', 'src/',
            'Run the unit tests of the tools repo', 'Running the tests now.', 'Refactor the parser module', 'Rename the helper in utils',
            'Add a dark theme to the app', 'How do I read a file in Node?', 'Use fs.readFileSync for small files.', 'Summarise the open pull request',
            'Check the rate limit handling', 'The client retries after the reset time.', 'oldHelperName', 'darkThemeSecret',
            ...u.topFiles.map((f) => f.path), ...u.topFilePaths,
        ];
        for (const b of banned) { expect(md, b).not.toContain(b); }
    });
});
