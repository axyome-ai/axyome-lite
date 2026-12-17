/**
 * One chat file → a small FileSummary: counts per UTC hour and model, tools, the project folder name, Copilot credits
 * and the Codex limits. No prompt text, no reply text, no tool arguments are kept.
 *
 * Counting rules, the same extractors as Axyome XM:
 *   Claude Code  usage records by (request_id, timestamp), '<synthetic>' excluded, deduplicated per file
 *                (V-UD2: 0.0087 % of tokens repeat across files); prompts = extractPrompt, sidechain excluded;
 *                tool calls = extractToolCalls, failures = extractToolResults is_error.
 *   Codex        the vendored parseRecords events: prompts (subagent excluded), calls, token rows deduplicated as
 *                codexUsages (usage_record rows win over token_count); input without its cached part (Codex
 *                counts cached tokens inside input). Tool failures are null (V-UD7).
 *   Copilot      per request: promptTokens / completionTokens / copilotCredits / modelId, else result.metadata
 *                promptTokens / outputTokens / resolvedModel. No cache split. Tool failures are null.
 *   Copilot agent host (#411, `<root>/<id>/events.jsonl`): prompts = user.message; requests, tokens per type and AI
 *                credits = session.usage_record (copilotUsage.tokenDetails, totalNanoAiu / 1e9); tool calls =
 *                tool.execution_start; edits = tool.execution_complete fileEdits. Shutdown and checkpoint totals are
 *                not read (they repeat the usage records).
 * Prompts and tool calls sit on rows with model '' (no model); requests and tokens on rows with the model.
 * v2 (0.4.0, LD-6): `edits` counts the files each assistant edited per UTC hour (files-touched.ts). Paths and counts
 * only: never patch text or file content.
 */
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { MAX_WHOLE_FILE_BYTES, type Assistant } from '../model';
import { isAgentHostFile } from '../locate/copilot-agent-host';
import { parseCopilotSession } from '../read/copilot';
import { parseAgentHostLines } from '../read/copilot-agent-host';
import { extractPrompt, extractTokenUsage as ccTokenUsage, extractToolCalls, extractToolResults, parseLine } from '../xm-core/capture/claude-code-parser';
import { newParseContext, parseRecords } from '../xm-core/capture/codex/codex-parser';
import type { CodexTokenUsage } from '../xm-core/types/codex';
import { latestRateLimits, type CodexLimits } from './codex-limits';
import { editKey, editedPathsClaude, editedPathsCodex, editedPathsCopilot, normalizeEditPath } from './files-touched';

export const SUMMARY_V = 2;
/** Bytes hashed at the start of a file to tell an appended file from a rewritten one. */
export const HEAD_BYTES = 64 * 1024;
/** Usage keys and tool_use ids kept after a summary, so a resumed read does not count a repeated streamed record twice. */
export const TAIL_KEYS = 200;

export interface HourRow {
    /** UTC hour, `YYYY-MM-DDTHH`. */
    hour: string;
    /** '' on rows that carry prompts and tool calls only. */
    model: string;
    prompts: number;
    requests: number;
    toolCalls: number;
    toolErrors: number | null;
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    credits: number | null;
    creditRequests: number;
}

export interface ToolStat { calls: number; errors: number | null }

/** The key of `FileSummary.tools`: the UTC hour of the call and the tool name. */
export const toolKey = (hour: string, name: string): string => `${hour}|${name}`;
export function splitToolKey(key: string): { hour: string; name: string } {
    const i = key.indexOf('|');
    return { hour: key.slice(0, i), name: key.slice(i + 1) };
}

export interface FileSummary {
    v: 2;
    assistant: Assistant;
    /** The chat the usage belongs to (a Claude Code subagent transcript names its parent chat). */
    id: string;
    file: string;
    size: number;
    mtimeMs: number;
    headHash: string;
    headLen: number;
    /** End of the last complete line read. */
    offset: number;
    project?: string;
    sub?: boolean;
    hours: HourRow[];
    /** Keyed by toolKey(hour, name), so a period filters tools like everything else. */
    tools: Record<string, ToolStat>;
    /** Edits per file, keyed by editKey(hour, absolute path) (LD-6). */
    edits: Record<string, number>;
    codexLimits?: CodexLimits;
    tail?: string[];
    /** Set when the file was not summarised: too large (Copilot) or unreadable. */
    skipped?: 'too-large' | 'unreadable';
}

/** What the scan needs to know about a file (a SessionRef, or a Claude Code subagent transcript). */
export interface UsageRef {
    assistant: Assistant;
    id: string;
    file: string;
    size: number;
    mtimeMs: number;
    project?: string;
    sub?: boolean;
}

export interface SummaryIo {
    readFile?: (file: string) => Buffer;
    /** Reads [start, end) of a file. */
    readRange?: (file: string, start: number, end: number) => Buffer;
}

const defaultReadRange = (file: string, start: number, end: number): Buffer => {
    const fd = fs.openSync(file, 'r');
    try {
        const len = Math.max(0, end - start);
        const buf = Buffer.alloc(len);
        let n = 0;
        while (n < len) {
            const r = fs.readSync(fd, buf, n, len - n, start + n);
            if (r <= 0) { break; }
            n += r;
        }
        return buf.subarray(0, n);
    } finally { fs.closeSync(fd); }
};

export function hourOf(ts: string | number | undefined): string | undefined {
    if (ts === undefined || ts === '') { return undefined; }
    const d = new Date(ts);
    const t = d.getTime();
    return Number.isNaN(t) ? undefined : d.toISOString().slice(0, 13);
}

export function headHashOf(buf: Buffer): string {
    return createHash('sha256').update(buf).digest('hex');
}

const newRow = (hour: string, model: string, nullErrors: boolean, nullCredits: boolean): HourRow => ({
    hour, model, prompts: 0, requests: 0, toolCalls: 0, toolErrors: nullErrors ? null : 0,
    input: 0, output: 0, cacheRead: 0, cacheWrite: 0, credits: nullCredits ? null : 0, creditRequests: 0,
});

/** Accumulates hour rows keyed by hour and model. */
class Rows {
    private readonly map = new Map<string, HourRow>();
    constructor(private readonly nullErrors: boolean) {}
    get(hour: string, model: string): HourRow {
        const k = `${hour}|${model}`;
        let r = this.map.get(k);
        if (!r) { r = newRow(hour, model, this.nullErrors, true); this.map.set(k, r); }
        return r;
    }
    load(rows: readonly HourRow[]): void { for (const r of rows) { this.map.set(`${r.hour}|${r.model}`, { ...r }); } }
    list(): HourRow[] { return [...this.map.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.model.localeCompare(b.model)); }
}

function base(ref: UsageRef, head: Buffer): Omit<FileSummary, 'hours' | 'tools' | 'edits' | 'offset'> {
    return {
        v: SUMMARY_V, assistant: ref.assistant, id: ref.id, file: ref.file, size: ref.size, mtimeMs: ref.mtimeMs,
        headHash: headHashOf(head), headLen: head.length, ...(ref.sub ? { sub: true } : {}),
    };
}

/** Complete lines of `buf` (a trailing unterminated line is included only when it parses as JSON). */
function splitLines(buf: Buffer): { lines: string[]; consumed: number } {
    const lines: string[] = [];
    let start = 0;
    for (let i = buf.indexOf(10, 0); i !== -1; i = buf.indexOf(10, start)) {
        lines.push(buf.toString('utf8', start, i).replace(/\r$/, ''));
        start = i + 1;
    }
    if (start < buf.length) {
        const last = buf.toString('utf8', start).replace(/\r$/, '');
        try { JSON.parse(last); lines.push(last); start = buf.length; } catch { /* still being written: read it next time */ }
    }
    return { lines: lines.filter((l) => l.trim()), consumed: start };
}

/** Bytes read per step from a Claude Code file (they reach hundreds of MB). */
export const CHUNK_BYTES = 8 * 1024 * 1024;

/** Calls `onLine` for each complete line of [start, end), chunk by chunk; returns the bytes consumed. */
function eachLine(file: string, start: number, end: number, readRange: NonNullable<SummaryIo['readRange']>, onLine: (l: string) => void): number {
    let pos = start;
    let carry: Buffer = Buffer.alloc(0);
    while (pos < end) {
        const chunk = readRange(file, pos, Math.min(end, pos + CHUNK_BYTES));
        if (chunk.length === 0) { break; }
        pos += chunk.length;
        const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
        const cut = buf.lastIndexOf(10);
        if (cut === -1) { carry = buf; continue; }
        for (const l of buf.toString('utf8', 0, cut).split('\n')) { const s = l.replace(/\r$/, ''); if (s.trim()) { onLine(s); } }
        carry = buf.subarray(cut + 1);
    }
    if (carry.length) {
        const { lines, consumed } = splitLines(carry);
        for (const l of lines) { onLine(l); }
        return pos - start - (carry.length - consumed);
    }
    return pos - start;
}

/** Claude Code: a full summary, or the part after `from.offset` when `from` is given (see summarizeFile). */
export function summarizeClaude(ref: UsageRef, io: SummaryIo = {}, from?: FileSummary): FileSummary {
    const readRange = io.readRange ?? defaultReadRange;
    const start = from ? from.offset : 0;
    const head = readRange(ref.file, 0, Math.min(HEAD_BYTES, ref.size));
    const rows = new Rows(false);
    const tools: Record<string, ToolStat> = {};
    const edits: Record<string, number> = {};
    const seen = new Set<string>(from?.tail ?? []);
    const keys: string[] = [...(from?.tail ?? [])];
    const callName = new Map<string, string>();
    let project = from?.project;
    const onLine = (line: string): void => {
        const rec = parseLine(line);
        if (!rec) { return; }
        if (!project && typeof rec.cwd === 'string' && rec.cwd) { project = path.basename(rec.cwd.replace(/[\\/]+$/, '')); }
        const hour = hourOf(typeof rec.timestamp === 'string' ? rec.timestamp : undefined);
        if (!hour) { return; }
        const p = extractPrompt(rec);
        if (p && p.is_sidechain === 0) { rows.get(hour, '').prompts += 1; }
        const calls = extractToolCalls(rec);
        const edited = calls.length ? editedPathsClaude(rec) : undefined;
        for (const c of calls) {
            // One call per tool_use id (as XM's cc_tool_calls): a streamed repeat of the same block is not a new call.
            const idKey = `t:${c.tool_use_id}`;
            if (seen.has(idKey)) { continue; }
            seen.add(idKey);
            keys.push(idKey);
            rows.get(hour, '').toolCalls += 1;
            const k = toolKey(hour, c.tool_name);
            callName.set(c.tool_use_id, k);
            const t = (tools[k] ??= { calls: 0, errors: 0 });
            t.calls += 1;
            const file = edited?.get(c.tool_use_id);
            if (file) { const ek = editKey(hour, file); edits[ek] = (edits[ek] ?? 0) + 1; }
        }
        for (const r of extractToolResults(rec)) {
            if (r.is_error !== 1) { continue; }
            const row = rows.get(hour, '');
            row.toolErrors = (row.toolErrors ?? 0) + 1;
            const k = callName.get(r.tool_use_id);
            if (k) { const t = (tools[k] ??= { calls: 0, errors: 0 }); t.errors = (t.errors ?? 0) + 1; }
        }
        const u = ccTokenUsage(rec);
        if (!u || u.model === '<synthetic>') { return; }
        const key = `${u.request_id}|${u.timestamp}`;
        if (seen.has(key)) { return; }
        seen.add(key);
        keys.push(key);
        const uh = hourOf(u.timestamp) ?? hour;
        const row = rows.get(uh, u.model ?? 'unknown');
        row.requests += 1;
        row.input += u.input_tokens;
        row.output += u.output_tokens;
        row.cacheRead += u.cache_read_input_tokens;
        row.cacheWrite += u.cache_creation_input_tokens;
    };
    const consumed = eachLine(ref.file, start, ref.size, readRange, onLine);
    return {
        ...base(ref, head),
        offset: start + consumed,
        ...(project ? { project } : {}),
        hours: rows.list(),
        tools,
        edits,
        tail: keys.slice(-TAIL_KEYS),
    };
}

/** Codex: always the whole rollout (they are small; the parser needs its turn context). */
export function summarizeCodex(ref: UsageRef, io: SummaryIo = {}): FileSummary {
    const buf = (io.readFile ?? fs.readFileSync)(ref.file);
    const { lines, consumed } = splitLines(buf);
    const { events, ctx } = parseRecords(lines, newParseContext(), { storeText: false, subagents: true });
    const rows = new Rows(true);
    const tools: Record<string, ToolStat> = {};
    const records: CodexTokenUsage[] = [];
    const counts: CodexTokenUsage[] = [];
    const seen = new Set<string>();
    for (const e of events) {
        if (e.k === 'prompt') {
            const h = hourOf(e.prompt.timestamp);
            if (h && !e.prompt.isSubagent) { rows.get(h, '').prompts += 1; }
        } else if (e.k === 'call') {
            const h = hourOf(e.call.timestamp);
            if (h) { rows.get(h, '').toolCalls += 1; }
            if (!h) { continue; }
            const t = (tools[toolKey(h, e.call.name)] ??= { calls: 0, errors: null });
            t.calls += 1;
        } else if (e.k === 'token') {
            const u = e.token;
            const key = `${u.origin}|${u.usageKey}`;
            if (seen.has(key)) { continue; }
            seen.add(key);
            (u.origin === 'usage_record' ? records : counts).push(u);
        }
    }
    for (const u of records.length > 0 ? records : counts) {
        const h = hourOf(u.timestamp);
        if (!h) { continue; }
        const row = rows.get(h, u.model ?? 'unknown');
        row.requests += 1;
        // Codex counts cached tokens inside input_tokens: input is kept without them, so the four parts add up to
        // Codex's own total (input + output) and cache hit = cache read / (input + cache read) as for Claude Code.
        row.input += Math.max(0, u.input - u.cached);
        row.output += u.output;
        row.cacheRead += u.cached;
        row.cacheWrite += u.cacheWrite;
    }
    const limits = latestRateLimits(lines);
    const cwd = ctx.cwd;
    const edits: Record<string, number> = {};
    for (const e of editedPathsCodex(lines, cwd ?? undefined)) { const k = editKey(e.hour, e.file); edits[k] = (edits[k] ?? 0) + 1; }
    return {
        ...base(ref, buf.subarray(0, Math.min(HEAD_BYTES, buf.length))),
        offset: consumed,
        ...(cwd ? { project: path.basename(cwd.replace(/[\\/]+$/, '')) } : {}),
        hours: rows.list(),
        tools,
        edits,
        ...(limits ? { codexLimits: limits } : {}),
    };
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * V-LD3 (F-UD1): the requests of a Copilot `.json` session, parsed one at a time from the bytes, with the top-level
 * `creationDate`. Parsing the whole file at once made the cold scan peak at 715 MB (the large Copilot files are all
 * `.json`); one request at a time gives the same objects. Throws on malformed JSON, like JSON.parse.
 */
export function eachCopilotJsonRequest(buf: Buffer, onRequest: (r: unknown) => void): { creationDate?: number } {
    let depth = 0;
    let inStr = false;
    let esc = false;
    let expectKey = false;
    let keyStart = -1;
    let key: string | undefined;
    let inRequests = false;
    let elemStart = -1;
    let creationDate: number | undefined;
    let sawTop = false;
    for (let i = 0; i < buf.length; i++) {
        const c = buf[i];
        if (inStr) {
            if (esc) { esc = false; } else if (c === 0x5c) { esc = true; } else if (c === 0x22) {
                inStr = false;
                if (keyStart >= 0) { key = buf.toString('utf8', keyStart, i); keyStart = -1; expectKey = false; }
            }
            continue;
        }
        if (c === 0x22) { inStr = true; if (depth === 1 && expectKey) { keyStart = i + 1; } continue; }
        if (c === 0x7b || c === 0x5b) { // { [
            if (depth === 0) { if (c !== 0x7b || sawTop) { throw new Error('not a session object'); } sawTop = true; expectKey = true; }
            if (depth === 1 && c === 0x5b && key === 'requests') { inRequests = true; }
            depth += 1;
            if (inRequests && depth === 3 && c === 0x7b) { elemStart = i; }
            continue;
        }
        if (c === 0x7d || c === 0x5d) { // } ]
            if (depth === 0) { throw new Error('unbalanced JSON'); }
            if (inRequests && depth === 3 && c === 0x7d && elemStart >= 0) {
                onRequest(JSON.parse(buf.toString('utf8', elemStart, i + 1)) as unknown);
                elemStart = -1;
            }
            depth -= 1;
            if (depth === 1 && c === 0x5d) { inRequests = false; }
            continue;
        }
        if (depth === 1 && c === 0x2c) { expectKey = true; continue; } // ,
        if (depth === 1 && c === 0x3a && key === 'creationDate') { // :
            const m = /^\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(buf.toString('latin1', i + 1, Math.min(buf.length, i + 64)));
            if (m) { creationDate = Number(m[1]); }
        }
    }
    if (depth !== 0 || inStr || !sawTop) { throw new Error('truncated JSON'); }
    return creationDate === undefined ? {} : { creationDate };
}

/** The summary of a file above MAX_WHOLE_FILE_BYTES: counted as skipped, nothing read. */
function tooLarge(ref: UsageRef): FileSummary {
    return { ...base(ref, Buffer.alloc(0)), offset: 0, hours: [], tools: {}, edits: {}, skipped: 'too-large', ...(ref.project ? { project: ref.project } : {}) };
}

/**
 * Copilot: `.jsonl` sessions are rebuilt whole (the vendored reconstructor replays patches); `.json` sessions are read
 * one request at a time (V-LD3). Above 64 MB the file is skipped.
 */
export function summarizeCopilot(ref: UsageRef, io: SummaryIo = {}): FileSummary {
    if (ref.size > MAX_WHOLE_FILE_BYTES) {
        return tooLarge(ref);
    }
    const buf = (io.readFile ?? fs.readFileSync)(ref.file);
    const rows = new Rows(true);
    const tools: Record<string, ToolStat> = {};
    const edits: Record<string, number> = {};
    let created: number | undefined;
    const onRequest = (raw: unknown): void => {
        const r = obj(raw);
        const h = hourOf(num(r.timestamp) ?? str(r.timestamp) ?? created ?? ref.mtimeMs);
        if (!h) { return; }
        const meta = obj(obj(r.result).metadata);
        const msg = obj(r.message);
        const text = str(msg.text) ?? str(msg.value);
        if (text && text.trim()) { rows.get(h, '').prompts += 1; }
        const model = str(r.modelId) ?? str(meta.resolvedModel) ?? 'unknown';
        const row = rows.get(h, model);
        row.requests += 1;
        row.input += num(r.promptTokens) ?? num(meta.promptTokens) ?? 0;
        row.output += num(r.completionTokens) ?? num(meta.outputTokens) ?? 0;
        const credits = num(r.copilotCredits);
        if (credits !== undefined) { row.credits = (row.credits ?? 0) + credits; row.creditRequests += 1; }
        for (const part of Array.isArray(r.response) ? r.response : []) {
            const p = obj(part);
            if (p.kind !== 'toolInvocationSerialized') { continue; }
            rows.get(h, '').toolCalls += 1;
            const name = str(p.toolId) ?? 'tool';
            const t = (tools[toolKey(h, name)] ??= { calls: 0, errors: null });
            t.calls += 1;
        }
        for (const f of editedPathsCopilot(r)) { const k = editKey(h, f); edits[k] = (edits[k] ?? 0) + 1; }
    };
    if (ref.file.toLowerCase().endsWith('.jsonl')) {
        const session = parseCopilotSession(buf.toString('utf8'), true);
        created = num((session as { creationDate?: unknown }).creationDate);
        for (const r of session.requests ?? []) { onRequest(r); }
    } else {
        // A request without a timestamp of its own takes the session's creationDate, which may come after the requests
        // in the file: such requests wait until the end.
        const pending: unknown[] = [];
        const head = eachCopilotJsonRequest(buf, (r) => {
            const t = obj(r).timestamp;
            if (created === undefined && num(t) === undefined && str(t) === undefined) { pending.push(r); } else { onRequest(r); }
        });
        created = head.creationDate;
        for (const r of pending) { onRequest(r); }
    }
    return {
        ...base(ref, buf.subarray(0, Math.min(HEAD_BYTES, buf.length))),
        offset: buf.length,
        ...(ref.project ? { project: ref.project } : {}),
        hours: rows.list(),
        tools,
        edits,
    };
}

/** One AI credit = 1e9 nano-AIU of the agent host's accounting (about one US cent at list price). */
export const NANO_AIU_PER_CREDIT = 1e9;
/** The agent host's tokenType values and the row field each one adds to. */
const TOKEN_FIELD = new Map<string, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>([['input', 'input'], ['output', 'output'], ['cache_read', 'cacheRead'], ['cache_write', 'cacheWrite']]);

/** Copilot agent host (#411): the whole `events.jsonl` (largest seen 0.7 MB), summarised again whenever it changes. */
export function summarizeCopilotAgentHost(ref: UsageRef, io: SummaryIo = {}): FileSummary {
    if (ref.size > MAX_WHOLE_FILE_BYTES) {
        return tooLarge(ref);
    }
    const buf = (io.readFile ?? fs.readFileSync)(ref.file);
    const rows = new Rows(true);
    const tools: Record<string, ToolStat> = {};
    const edits: Record<string, number> = {};
    for (const r of parseAgentHostLines(buf.toString('utf8')).records) {
        const h = hourOf(r.timestamp);
        if (!h) { continue; }
        const d = r.data;
        if (r.type === 'user.message') {
            if (typeof d.content === 'string' && d.content.trim()) { rows.get(h, '').prompts += 1; }
        } else if (r.type === 'session.usage_record') {
            const u = obj(d.usage);
            const cu = obj(u.copilotUsage);
            const row = rows.get(h, str(u.model) ?? 'unknown');
            row.requests += 1;
            for (const td of Array.isArray(cu.tokenDetails) ? cu.tokenDetails : []) {
                const t = obj(td);
                const f = TOKEN_FIELD.get(str(t.tokenType) ?? '');
                if (f) { row[f] += num(t.tokenCount) ?? 0; }
            }
            const nano = num(cu.totalNanoAiu);
            if (nano !== undefined) { row.credits = (row.credits ?? 0) + nano / NANO_AIU_PER_CREDIT; row.creditRequests += 1; }
        } else if (r.type === 'tool.execution_start') {
            rows.get(h, '').toolCalls += 1;
            const t = (tools[toolKey(h, str(d.toolName) ?? 'tool')] ??= { calls: 0, errors: null });
            t.calls += 1;
        } else if (r.type === 'tool.execution_complete') {
            const files = new Set<string>();
            for (const f of Array.isArray(d.fileEdits) ? d.fileEdits : []) {
                const fp = str(obj(f).path);
                if (fp) { files.add(normalizeEditPath(fp)); }
            }
            for (const f of files) { const k = editKey(h, f); edits[k] = (edits[k] ?? 0) + 1; }
        }
    }
    return {
        ...base(ref, buf.subarray(0, Math.min(HEAD_BYTES, buf.length))),
        offset: buf.length,
        ...(ref.project ? { project: ref.project } : {}),
        hours: rows.list(),
        tools,
        edits,
    };
}

function addRow(into: HourRow, r: HourRow): void {
    into.prompts += r.prompts;
    into.requests += r.requests;
    into.toolCalls += r.toolCalls;
    if (r.toolErrors !== null) { into.toolErrors = (into.toolErrors ?? 0) + r.toolErrors; }
    into.input += r.input;
    into.output += r.output;
    into.cacheRead += r.cacheRead;
    into.cacheWrite += r.cacheWrite;
    if (r.credits !== null) { into.credits = (into.credits ?? 0) + r.credits; }
    into.creditRequests += r.creditRequests;
}

/** A summary of the bytes before `delta`'s start plus `delta` (Claude Code append resume). */
export function mergeSummary(prev: FileSummary, delta: FileSummary): FileSummary {
    const map = new Map<string, HourRow>();
    for (const r of [...prev.hours, ...delta.hours]) {
        const k = `${r.hour}|${r.model}`;
        const cur = map.get(k);
        if (cur) { addRow(cur, r); } else { map.set(k, { ...r }); }
    }
    const tools: Record<string, ToolStat> = {};
    for (const src of [prev.tools, delta.tools]) {
        for (const [name, t] of Object.entries(src)) {
            const cur = tools[name];
            if (!cur) { tools[name] = { ...t }; continue; }
            cur.calls += t.calls;
            if (t.errors !== null) { cur.errors = (cur.errors ?? 0) + t.errors; }
        }
    }
    const edits: Record<string, number> = { ...prev.edits };
    for (const [k, n] of Object.entries(delta.edits)) { edits[k] = (edits[k] ?? 0) + n; }
    return {
        ...delta,
        ...(prev.project || delta.project ? { project: prev.project ?? delta.project } : {}),
        hours: [...map.values()].sort((a, b) => a.hour.localeCompare(b.hour) || a.model.localeCompare(b.model)),
        tools,
        edits,
        tail: [...(delta.tail ?? [])].slice(-TAIL_KEYS),
    };
}

/**
 * The summary of one file. With `prev` (a cached summary of the same Claude Code file, `cachedOrStale` = 'resume'),
 * only the appended bytes are read and merged.
 */
export function summarizeFile(ref: UsageRef, io: SummaryIo = {}, prev?: FileSummary): FileSummary {
    try {
        if (ref.assistant === 'claude') {
            return prev ? mergeSummary(prev, summarizeClaude(ref, io, prev)) : summarizeClaude(ref, io);
        }
        if (ref.assistant === 'codex') { return summarizeCodex(ref, io); }
        return isAgentHostFile(ref.file) ? summarizeCopilotAgentHost(ref, io) : summarizeCopilot(ref, io);
    } catch {
        return { ...base(ref, Buffer.alloc(0)), offset: 0, hours: [], tools: {}, edits: {}, skipped: 'unreadable', ...(ref.project ? { project: ref.project } : {}) };
    }
}
