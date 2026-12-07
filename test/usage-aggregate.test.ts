/** UA-1…UA-8: summaries → the Usage tab's figures. Local days use a fixed offset (no machine zone). */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { aggregateUsage, localDayOfHour, periodRange } from '../src/usage/aggregate';
import { summarizeFile, type FileSummary, type HourRow, type UsageRef } from '../src/usage/summary';
import { FIXTURES } from './helpers';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

function summary(assistant: UsageRef['assistant'], name: string, id: string, project?: string): FileSummary {
    const file = path.join(FIXTURES, name);
    const st = fs.statSync(file);
    return summarizeFile({ assistant, id, file, size: st.size, mtimeMs: st.mtimeMs, project });
}
const three = (): FileSummary[] => [
    summary('claude', 'claude-tools.jsonl', 'claude:tools', '-home-test-tools-repo'),
    summary('codex', 'codex-rate-limits.jsonl', 'codex:limits'),
    summary('copilot', 'copilot-credits.jsonl', 'copilot:credits', 'demo-workspace'),
];

describe('periods', () => {
    it('UA-1 today, 7, 30, 90 and all, with the previous period of the same length', () => {
        const r = (p: Parameters<typeof periodRange>[0]) => { const x = periodRange(p, NOW, 0); return [iso(x.from), iso(x.prevFrom), iso(x.prevTo)]; };
        expect(r('today')).toEqual(['2026-11-20T00:00:00.000Z', '2026-11-19T00:00:00.000Z', '2026-11-19T12:00:00.000Z']);
        expect(r(7)).toEqual(['2026-11-14T00:00:00.000Z', '2026-11-07T00:00:00.000Z', '2026-11-14T00:00:00.000Z']);
        expect(r(30)).toEqual(['2026-10-22T00:00:00.000Z', '2026-09-22T00:00:00.000Z', '2026-10-22T00:00:00.000Z']);
        expect(r(90)).toEqual(['2026-08-23T00:00:00.000Z', '2026-05-25T00:00:00.000Z', '2026-08-23T00:00:00.000Z']);
        expect(r('all')).toEqual([null, null, null]);
        expect(periodRange(7, NOW, 0).to).toBe(NOW);
    });

    it('UA-2 UTC hours across midnight for UTC-5 and UTC+9', () => {
        expect(localDayOfHour('2026-11-20T03', -300)).toBe('2026-11-19');
        expect(localDayOfHour('2026-11-20T05', -300)).toBe('2026-11-20');
        expect(localDayOfHour('2026-11-20T14', 540)).toBe('2026-11-20');
        expect(localDayOfHour('2026-11-20T15', 540)).toBe('2026-11-21');
    });
});

describe('aggregateUsage', () => {
    it('UA-3 the tiles equal the hand sums of the three fixtures; one active day', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        // Claude Code: prompts 2, requests 3 (the streamed repeat once), tools 4, tokens 1,160 + 2,220 + 430.
        // Codex: prompts 2, 3 token rows (cumulative 440, 506, 508), tokens 508. Copilot: 3 prompts, 3 requests, 3 tools, 3,850 tokens, 3.75 credits.
        expect(u.tiles).toEqual({ prompts: 7, requests: 9, toolCalls: 7, activeDays: 1, tokens: 3810 + 508 + 3850, credits: 3.75 });
        expect(u.perDay.at(-1)).toEqual({ date: '2026-11-20', copilot: 3, claude: 2, codex: 2, toolCalls: 7 });
        expect(u.perDay).toHaveLength(7);
        expect(u.byAssistant.claude).toEqual({ input: 600, output: 60, cacheRead: 3000, cacheWrite: 150, total: 3810, requests: 3 });
        expect(u.byAssistant.copilot?.cacheRead).toBe(0);
    });

    it('UA-4 an empty previous period gives "new", never a division by zero', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        expect(u.deltas).toEqual({ prompts: 'new', requests: 'new', toolCalls: 'new', activeDays: 'new', tokens: 'new', credits: 'new' });
        expect(aggregateUsage(three(), { period: 'all', now: NOW, offsetMin: 0 }).deltas.tokens).toBeNull();
    });

    it('UA-5 models: cache hit = cacheRead / (input + cacheRead); Copilot rows show no cache split', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        const a = u.models.find((m) => m.model === 'claude-model-a');
        expect(a).toMatchObject({ assistant: 'claude', requests: 2, input: 300, cacheRead: 3000, total: 3380 });
        expect(a?.cacheHit).toBeCloseTo(3000 / 3300, 10);
        for (const m of u.models.filter((x) => x.assistant === 'copilot')) { expect(m.cacheHit).toBeNull(); }
        expect(u.models.find((m) => m.model === 'copilot/model-b')?.credits).toBe(2.25);
        expect(u.models.map((m) => m.total)).toEqual([...u.models.map((m) => m.total)].sort((x, y) => y - x));
        expect(u.models.some((m) => m.model === '')).toBe(false);
    });

    it('UA-6 one row per project; Claude Code uses the folder name, never the storage slug', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0 });
        expect(u.projects.map((p) => p.project).sort()).toEqual(['demo-workspace', 'limits-repo', 'tools-repo']);
        expect(JSON.stringify(u.projects)).not.toContain('-home-test');
        expect(u.projects.find((p) => p.project === 'demo-workspace')).toMatchObject({ chats: 1, prompts: 3, credits: 3.75 });
    });

    it('UA-7 coverage: "Copilot credits found in 1 of 2 chats" for a legacy file plus the credits file', () => {
        const files = [...three(), summary('copilot', 'copilot-legacy.json', 'copilot:legacy', 'demo-workspace')];
        const u = aggregateUsage(files, { period: 7, now: NOW, offsetMin: 0 });
        expect(u.coverage[0]).toBe('Copilot credits found in 1 of 2 chats in this period; older Copilot chats did not record them.');
        expect(u.coverage).toContain('Codex tool failures: not recorded.');
    });

    it('UA-8 the Codex filter: only Codex figures, and the limits card', () => {
        const u = aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0, assistants: ['codex'] });
        expect(u.assistants).toEqual(['codex']);
        expect(u.tiles).toMatchObject({ prompts: 2, requests: 3, tokens: 508, credits: null });
        expect(u.byAssistant.claude).toBeNull();
        expect(u.byAssistant.copilot).toBeNull();
        expect(u.models.every((m) => m.assistant === 'codex')).toBe(true);
        expect(u.codexLimits?.windows.map((w) => w.minutes)).toEqual([300, 10080]);
        expect(aggregateUsage(three(), { period: 7, now: NOW, offsetMin: 0, assistants: ['claude'] }).codexLimits).toBeUndefined();
    });
});

/** UA-9, UA-10: the 0.4.0 additions, from hand-built summaries. */
describe('aggregateUsage 0.4.0', () => {
    const row = (hour: string, over: Partial<HourRow> = {}): HourRow => ({ hour, model: '', prompts: 0, requests: 0, toolCalls: 0, toolErrors: null, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, credits: null, creditRequests: 0, ...over });
    const file = (id: string, assistant: FileSummary['assistant'], project: string | undefined, hours: HourRow[]): FileSummary => ({
        v: 2, assistant, id, file: `/x/${id}`, size: 1, mtimeMs: 0, headHash: '', headLen: 0, offset: 0, ...(project ? { project } : {}), hours, tools: {}, edits: {},
    });

    it('UA-9 creditsMonth holds this month\'s days only', () => {
        const f = file('copilot:c', 'copilot', 'p', [
            row('2026-10-31T12', { credits: 5, creditRequests: 1 }),
            row('2026-11-02T09', { credits: 1.5, creditRequests: 1 }),
            row('2026-11-10T09', { credits: 1, creditRequests: 1 }), row('2026-11-10T15', { credits: 1, creditRequests: 1 }),
            row('2026-11-20T08', { credits: 0.25, creditRequests: 1 }),
        ]);
        const u = aggregateUsage([f], { period: 7, now: NOW, offsetMin: 0 });
        expect(u.creditsMonth).toEqual([{ date: '2026-11-02', credits: 1.5 }, { date: '2026-11-10', credits: 2 }, { date: '2026-11-20', credits: 0.25 }]);
    });

    it('UA-10 projectSpark: 30 values per project; the sums equal the project rows', () => {
        const files = [
            file('claude:a', 'claude', 'alpha', [row('2026-10-21T10', { prompts: 7 }), row('2026-10-22T10', { prompts: 2 }), row('2026-11-20T09', { prompts: 3 })]),
            file('codex:b', 'codex', 'beta', [row('2026-11-01T10', { prompts: 4 })]),
        ];
        const u = aggregateUsage(files, { period: 30, now: NOW, offsetMin: 0 });
        expect(Object.keys(u.projectSpark).sort()).toEqual(['alpha', 'beta']);
        expect(u.projectSpark.alpha).toHaveLength(30);
        expect(u.projectSpark.beta).toHaveLength(30);
        expect(u.projectSpark.alpha[0]).toBe(2);
        expect(u.projectSpark.alpha[29]).toBe(3);
        for (const p of u.projects) { expect(u.projectSpark[p.project].reduce((a, b) => a + b, 0), p.project).toBe(p.prompts); }
        expect(u.projects.map((p) => [p.project, p.prompts])).toEqual(expect.arrayContaining([['alpha', 5], ['beta', 4]]));
    });
});
