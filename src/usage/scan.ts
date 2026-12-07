/**
 * The usage scan, in process: used by the worker (extension) and by `axyome-lite usage` (no cache, OD-UD2).
 * Newest files first; a file whose size and mtime match the cache is not opened; a grown Claude Code file is resumed.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { Discovery } from '../locate';
import { cachedOrStale } from './cache';
import { headHashOf, summarizeFile, type FileSummary, type SummaryIo, type UsageRef } from './summary';

export interface ScanProgress { done: number; total: number; fromCache: number }

export interface ScanOptions {
    signal?: { readonly aborted: boolean };
    onProgress?: (p: ScanProgress) => void;
    /** Called with each summary read from disk (not with cached ones). */
    onSummary?: (s: FileSummary) => void;
    io?: SummaryIo;
    headHash?: (file: string, len: number) => string | undefined;
    /** Lets the event loop run between files (the worker answers "abort" this way). */
    yieldEvery?: number;
}

export interface ScanResult { files: Record<string, FileSummary>; read: number; fromCache: number; aborted: boolean }

export function fileHeadHash(file: string, len: number): string | undefined {
    try {
        const fd = fs.openSync(file, 'r');
        try {
            const buf = Buffer.alloc(len);
            const n = fs.readSync(fd, buf, 0, len, 0);
            return n === len ? headHashOf(buf) : undefined;
        } finally { fs.closeSync(fd); }
    } catch { return undefined; }
}

/** The files to scan: every chat, plus Claude Code subagent transcripts counted under their parent chat. */
export function usageRefs(d: Pick<Discovery, 'sessions' | 'claudeSubagents'>, stat: (f: string) => { size: number } | undefined = (f) => { try { return fs.statSync(f); } catch { return undefined; } }): UsageRef[] {
    const refs: UsageRef[] = d.sessions.map((s) => ({ assistant: s.assistant, id: s.id, file: s.file, size: s.size, mtimeMs: s.mtimeMs, project: s.project }));
    for (const sub of d.claudeSubagents) {
        const st = stat(sub.file);
        if (!st) { continue; }
        const sid = path.basename(path.dirname(path.dirname(sub.file)));
        refs.push({ assistant: 'claude', id: `claude:${sid}`, file: sub.file, size: st.size, mtimeMs: sub.mtimeMs, sub: true });
    }
    return refs.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export async function scanUsage(refs: readonly UsageRef[], cached: Record<string, FileSummary>, opts: ScanOptions = {}): Promise<ScanResult> {
    const files: Record<string, FileSummary> = {};
    const total = refs.length;
    const headHash = opts.headHash ?? fileHeadHash;
    const yieldEvery = opts.yieldEvery ?? 1;
    let read = 0;
    let fromCache = 0;
    let done = 0;
    const ordered = [...refs].sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const ref of ordered) {
        if (opts.signal?.aborted) { return { files, read, fromCache, aborted: true }; }
        const prev = cached[ref.file];
        const how = cachedOrStale(prev, ref, headHash);
        if (how === 'cached' && prev) {
            files[ref.file] = prev.id === ref.id ? prev : { ...prev, id: ref.id };
            fromCache += 1;
        } else {
            const s = summarizeFile(ref, opts.io, how === 'resume' ? prev : undefined);
            files[ref.file] = s;
            read += 1;
            opts.onSummary?.(s);
            if (yieldEvery > 0 && read % yieldEvery === 0) { await new Promise<void>((r) => setImmediate(r)); }
        }
        done += 1;
        opts.onProgress?.({ done, total, fromCache });
    }
    return { files, read, fromCache, aborted: false };
}
