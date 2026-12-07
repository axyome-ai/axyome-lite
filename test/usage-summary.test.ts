/** US-1…US-10, MEM-1: one chat file → FileSummary. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { addCodex, codexUsages, sumClaudeLines, type TokenTotals } from '../src/stats/tokens';
import { MAX_WHOLE_FILE_BYTES } from '../src/model';
import { aggregateUsage } from '../src/usage/aggregate';
import { eachCopilotJsonRequest, headHashOf, HEAD_BYTES, mergeSummary, splitToolKey, summarizeClaude, summarizeCodex, summarizeCopilot, summarizeFile, type FileSummary, type HourRow, type UsageRef } from '../src/usage/summary';
import { FIXTURES, tmpDir } from './helpers';

const fx = (name: string): string => path.join(FIXTURES, name);
const refOf = (assistant: UsageRef['assistant'], file: string, id = `${assistant}:x`): UsageRef => {
    const st = fs.statSync(file);
    return { assistant, id, file, size: st.size, mtimeMs: st.mtimeMs, project: 'demo-workspace' };
};
const zero = (): TokenTotals => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, records: 0 });
const sum = (rows: HourRow[], k: keyof Pick<HourRow, 'prompts' | 'requests' | 'toolCalls' | 'input' | 'output' | 'cacheRead' | 'cacheWrite'>): number => rows.reduce((a, r) => a + r[k], 0);
const tokens = (s: FileSummary): number => s.hours.reduce((a, r) => a + r.input + r.output + r.cacheRead + r.cacheWrite, 0);
const toolsByName = (s: FileSummary): Record<string, { calls: number; errors: number | null }> => {
    const out: Record<string, { calls: number; errors: number | null }> = {};
    for (const [k, t] of Object.entries(s.tools)) {
        const { name } = splitToolKey(k);
        const cur = (out[name] ??= { calls: 0, errors: t.errors === null ? null : 0 });
        cur.calls += t.calls;
        if (t.errors !== null) { cur.errors = (cur.errors ?? 0) + t.errors; }
    }
    return out;
};

describe('summarizeClaude', () => {
    it('US-1 two models; the streamed duplicate counts once; tokens equal sumClaudeLines', () => {
        const s = summarizeClaude(refOf('claude', fx('claude-tools.jsonl')));
        const models = new Set(s.hours.filter((r) => r.model).map((r) => r.model));
        expect([...models].sort()).toEqual(['claude-model-a', 'claude-model-b']);
        expect(sum(s.hours, 'requests')).toBe(3);
        const acc = zero();
        sumClaudeLines(fs.readFileSync(fx('claude-tools.jsonl'), 'utf8').split('\n'), '2000-01-01', '2100-01-01', new Set(), acc);
        expect(acc.records).toBe(3);
        expect(tokens(s)).toBe(acc.total);
        expect(tokens(s)).toBe(1160 + 2220 + 430);
        expect(sum(s.hours, 'prompts')).toBe(2);
        expect(s.project).toBe('tools-repo');
        expect(s.hours.map((r) => r.hour)).toContain('2026-11-20T09');
    });

    it('US-2 4 tool calls, 1 failure on the tool that failed', () => {
        const s = summarizeClaude(refOf('claude', fx('claude-tools.jsonl')));
        expect(sum(s.hours, 'toolCalls')).toBe(4);
        expect(s.hours.reduce((a, r) => a + (r.toolErrors ?? 0), 0)).toBe(1);
        expect(toolsByName(s)).toEqual({ Bash: { calls: 1, errors: 1 }, Read: { calls: 2, errors: 0 }, Edit: { calls: 1, errors: 0 } });
    });

    it('US-3 a <synthetic> usage record is not counted', () => {
        const dir = tmpDir();
        const f = path.join(dir, 's.jsonl');
        const rec = { type: 'assistant', sessionId: 's', requestId: 'r1', timestamp: '2026-11-20T09:00:00.000Z', message: { model: '<synthetic>', content: [], usage: { input_tokens: 5, output_tokens: 5 } } };
        fs.writeFileSync(f, `${JSON.stringify(rec)}\n`);
        const s = summarizeClaude(refOf('claude', f));
        expect(sum(s.hours, 'requests')).toBe(0);
        expect(tokens(s)).toBe(0);
    });
});

describe('summarizeCodex', () => {
    it('US-4 tokens equal addCodex(codexUsages(lines)); model from the turn context', () => {
        const file = fx('codex-rollout.jsonl');
        const s = summarizeCodex(refOf('codex', file));
        const acc = zero();
        addCodex(codexUsages(fs.readFileSync(file, 'utf8').split('\n')), '2000-01-01', '2100-01-01', acc);
        expect(tokens(s)).toBe(acc.total);
        expect(sum(s.hours, 'requests')).toBe(acc.records);
        expect(sum(s.hours, 'cacheRead')).toBe(acc.cacheRead);
        expect(sum(s.hours, 'input')).toBe(acc.input - acc.cacheRead);
        expect([...new Set(s.hours.filter((r) => r.requests > 0).map((r) => r.model))]).toEqual(['codex-test']);
        expect(sum(s.hours, 'prompts')).toBe(2);
        expect(s.project).toBe('demo-repo');
        expect(s.hours.every((r) => r.toolErrors === null && r.credits === null)).toBe(true);
    });

    it('US-5 codexLimits = the newest event with windows: 300 and 10,080 minutes', () => {
        const s = summarizeCodex(refOf('codex', fx('codex-rate-limits.jsonl')));
        expect(s.codexLimits).toEqual({
            at: '2026-11-20T08:01:00.000Z',
            plan: 'plus',
            windows: [
                { minutes: 300, usedPercent: 15, resetsAt: '2026-11-20T09:30:00.000Z' },
                { minutes: 10080, usedPercent: 41, resetsAt: '2026-11-25T00:00:00.000Z' },
            ],
        });
    });
});

describe('summarizeCopilot', () => {
    it('US-6 3 requests; credits summed over the 2 that have them; models from modelId', () => {
        const s = summarizeCopilot(refOf('copilot', fx('copilot-credits.jsonl')));
        expect(sum(s.hours, 'requests')).toBe(3);
        expect(s.hours.reduce((a, r) => a + (r.credits ?? 0), 0)).toBe(3.75);
        expect(s.hours.reduce((a, r) => a + r.creditRequests, 0)).toBe(2);
        expect(new Set(s.hours.filter((r) => r.model).map((r) => r.model))).toEqual(new Set(['copilot/model-a', 'copilot/model-b']));
        expect(sum(s.hours, 'input')).toBe(3500);
        expect(sum(s.hours, 'output')).toBe(350);
        expect(sum(s.hours, 'cacheRead')).toBe(0);
        expect(sum(s.hours, 'toolCalls')).toBe(3);
        expect(toolsByName(s)).toEqual({ copilot_readFile: { calls: 2, errors: null }, copilot_createFile: { calls: 1, errors: null } });
        expect(s.project).toBe('demo-workspace');
    });

    it('US-7 a request with only result.metadata tokens and model', () => {
        const dir = tmpDir();
        const f = path.join(dir, 'm.json');
        fs.writeFileSync(f, JSON.stringify({ version: 3, requests: [{ requestId: 'r', timestamp: Date.parse('2026-11-20T09:00:00Z'), message: { text: 'hello' }, response: [], result: { metadata: { promptTokens: 700, outputTokens: 70, resolvedModel: 'model-from-metadata' } } }] }));
        const s = summarizeCopilot(refOf('copilot', f));
        expect(sum(s.hours, 'input')).toBe(700);
        expect(sum(s.hours, 'output')).toBe(70);
        expect(s.hours.find((r) => r.requests > 0)?.model).toBe('model-from-metadata');
    });

    it('US-8 the legacy file: requests counted, tokens 0, credits null (not 0)', () => {
        const s = summarizeCopilot(refOf('copilot', fx('copilot-legacy.json')));
        expect(sum(s.hours, 'requests')).toBe(2);
        expect(tokens(s)).toBe(0);
        expect(s.hours.every((r) => r.credits === null)).toBe(true);
    });
});

describe('summarizeFile', () => {
    it('US-9 a Claude Code file grown by 2 lines: the resumed summary equals a full one; the tail dedups a repeat', () => {
        const dir = tmpDir();
        const f = path.join(dir, 'grow.jsonl');
        const all = fs.readFileSync(fx('claude-tools.jsonl'), 'utf8').split('\n').filter(Boolean);
        fs.writeFileSync(f, `${all.slice(0, 5).join('\n')}\n`);
        const first = summarizeFile(refOf('claude', f));
        // Two more lines: a streamed repeat of the last usage record (same request id and time), then the rest.
        fs.appendFileSync(f, `${all[4]}\n${all.slice(5).join('\n')}\n`);
        const ref = refOf('claude', f);
        const resumed = summarizeFile(ref, {}, first);
        const full = summarizeFile(ref);
        expect(resumed.offset).toBe(fs.statSync(f).size);
        expect(resumed.hours).toEqual(full.hours);
        expect(sum(resumed.hours, 'requests')).toBe(3);
        expect(toolsByName(resumed).Read.calls).toBe(2); // the repeated line's 2 tool_use ids are in the tail: not counted again
        expect(resumed.headHash).toBe(full.headHash);
        const merged = mergeSummary(first, summarizeClaude(ref, {}, first));
        expect(merged.hours).toEqual(resumed.hours);
    });

    it('US-10 a file whose first bytes changed is summarised again from byte 0', () => {
        const dir = tmpDir();
        const f = path.join(dir, 'rewrite.jsonl');
        fs.writeFileSync(f, fs.readFileSync(fx('claude-tools.jsonl')));
        const first = summarizeFile(refOf('claude', f));
        fs.writeFileSync(f, fs.readFileSync(fx('claude-tools.jsonl'), 'utf8').replace('Run the unit tests', 'Run the other tests') + '\n');
        const head = fs.readFileSync(f).subarray(0, Math.min(HEAD_BYTES, first.headLen));
        expect(headHashOf(head)).not.toBe(first.headHash);
        const reads: [number, number][] = [];
        const ref = refOf('claude', f);
        summarizeFile(ref, { readRange: (file, a, b) => { reads.push([a, b]); const buf = fs.readFileSync(file); return buf.subarray(a, b); } });
        expect(reads.some(([a]) => a === 0)).toBe(true);
    });
});

/** MEM-1 (V-LD3): Copilot `.json` sessions are read one request at a time; the totals do not change. */
describe('eachCopilotJsonRequest', () => {
    it('MEM-1 the same requests as JSON.parse; braces in strings; creationDate after the requests; bad files counted in coverage', () => {
        const legacy = fs.readFileSync(fx('copilot-legacy.json'));
        const seen: unknown[] = [];
        expect(eachCopilotJsonRequest(legacy, (r) => seen.push(r))).toEqual({ creationDate: 1795158000000 });
        expect(seen).toEqual((JSON.parse(legacy.toString('utf8')) as { requests: unknown[] }).requests);

        const tricky = { requests: [{ message: { text: 'a } ] { " \ requests' }, timestamp: 5 }, { message: { text: 'second' } }], other: { requests: [1, 2] }, creationDate: 1795165200000 };
        const got: unknown[] = [];
        expect(eachCopilotJsonRequest(Buffer.from(JSON.stringify(tricky)), (r) => got.push(r))).toEqual({ creationDate: 1795165200000 });
        expect(got).toEqual(tricky.requests);
        expect(() => eachCopilotJsonRequest(Buffer.from(JSON.stringify(tricky).slice(0, -3)), () => undefined)).toThrow();

        // A request without its own timestamp takes the creationDate that follows it in the file.
        const dir = tmpDir();
        const late = path.join(dir, 'late.json');
        fs.writeFileSync(late, JSON.stringify({ requests: [{ message: { text: 'hi' }, response: [], promptTokens: 10, completionTokens: 1 }], creationDate: 1795165200000 }));
        const s = summarizeCopilot(refOf('copilot', late));
        expect(s.hours.map((r) => r.hour)).toEqual(['2026-11-20T09', '2026-11-20T09']); // 1795165200000 = 2026-11-20 09:00 UTC
        expect(sum(s.hours, 'prompts')).toBe(1);
        expect(sum(s.hours, 'input')).toBe(10);

        const broken = path.join(dir, 'broken.json');
        fs.writeFileSync(broken, legacy.subarray(0, legacy.length - 10));
        const bad = summarizeFile(refOf('copilot', broken, 'copilot:broken'));
        expect(bad.skipped).toBe('unreadable');
        const big = summarizeFile({ ...refOf('copilot', late, 'copilot:big'), size: MAX_WHOLE_FILE_BYTES + 1 });
        expect(big.skipped).toBe('too-large');
        const cov = aggregateUsage([bad, big, summarizeFile(refOf('copilot', fx('copilot-legacy.json'), 'copilot:ok'))], { period: 'all', now: Date.parse('2026-11-20T12:00:00Z'), offsetMin: 0 }).coverage;
        expect(cov).toContain('1 chat could not be read.');
        expect(cov).toContain('1 Copilot chat is larger than 64 MB and not counted.');
    });
});
