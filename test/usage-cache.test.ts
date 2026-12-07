/** UC-1…UC-6: the usage cache. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { CACHE_FILE, cachedOrStale, emptyCache, loadUsageCache, saveUsageCache, type CacheFs } from '../src/usage/cache';
import { headHashOf, summarizeFile, type FileSummary, type UsageRef } from '../src/usage/summary';
import { FIXTURES, tmpDir } from './helpers';

const refOf = (assistant: UsageRef['assistant'], file: string): UsageRef => {
    const st = fs.statSync(file);
    return { assistant, id: `${assistant}:x`, file, size: st.size, mtimeMs: st.mtimeMs };
};

/** A recording fs: every write-like call is logged, then passed to the real fs. */
function recordingFs(over: Partial<CacheFs> = {}): { fsx: CacheFs; writes: string[] } {
    const writes: string[] = [];
    const fsx: CacheFs = {
        readFileSync: fs.readFileSync, existsSync: fs.existsSync, closeSync: fs.closeSync, fsyncSync: fs.fsyncSync,
        writeFileSync: ((f: fs.PathOrFileDescriptor, d: string) => { writes.push(`write ${String(f)}`); return fs.writeFileSync(f, d); }) as CacheFs['writeFileSync'],
        openSync: ((f: fs.PathLike, flags: fs.OpenMode) => { writes.push(`open ${String(f)} ${String(flags)}`); return fs.openSync(f, flags); }) as CacheFs['openSync'],
        renameSync: (a: fs.PathLike, b: fs.PathLike) => { writes.push(`rename ${String(a)} ${String(b)}`); return fs.renameSync(a, b); },
        copyFileSync: ((a: fs.PathLike, b: fs.PathLike) => { writes.push(`copy ${String(a)} ${String(b)}`); return fs.copyFileSync(a, b); }) as CacheFs['copyFileSync'],
        mkdirSync: ((p: fs.PathLike, o?: fs.MakeDirectoryOptions) => { writes.push(`mkdir ${String(p)}`); return fs.mkdirSync(p, o); }) as CacheFs['mkdirSync'],
        unlinkSync: (p: fs.PathLike) => { writes.push(`unlink ${String(p)}`); return fs.unlinkSync(p); },
        ...over,
    };
    return { fsx, writes };
}

const sample = (): Record<string, FileSummary> => {
    const f = path.join(FIXTURES, 'claude-tools.jsonl');
    return { [f]: summarizeFile(refOf('claude', f)) };
};

describe('usage cache', () => {
    it('UC-1 no file; a valid file; an unknown v; broken JSON', () => {
        const dir = tmpDir();
        expect(loadUsageCache(dir)).toEqual({ cache: emptyCache(), rebuilt: false });
        expect(saveUsageCache(dir, { ...emptyCache(), files: sample() })).toBe('saved');
        const ok = loadUsageCache(dir);
        expect(ok.rebuilt).toBe(false);
        expect(Object.keys(ok.cache.files)).toEqual(Object.keys(sample()));
        const file = path.join(dir, CACHE_FILE);
        fs.rmSync(`${file}.bak`, { force: true });
        fs.writeFileSync(file, JSON.stringify({ v: 99, savedAt: '', files: {} }));
        expect(loadUsageCache(dir)).toEqual({ cache: emptyCache(), rebuilt: true });
        expect(fs.existsSync(`${file}.bad`)).toBe(true);
        expect(fs.existsSync(file)).toBe(false);
        fs.writeFileSync(file, '{ not json');
        fs.rmSync(`${file}.bad`);
        expect(loadUsageCache(dir)).toEqual({ cache: emptyCache(), rebuilt: true });
        expect(fs.readFileSync(`${file}.bad`, 'utf8')).toBe('{ not json');
    });

    it('UC-2 a crash between the temp write and the rename leaves the old file intact', () => {
        const dir = tmpDir();
        const first = { ...emptyCache(), files: sample() };
        expect(saveUsageCache(dir, first)).toBe('saved');
        const before = fs.readFileSync(path.join(dir, CACHE_FILE), 'utf8');
        const { fsx } = recordingFs({ renameSync: () => { throw new Error('simulated crash'); } });
        expect(saveUsageCache(dir, emptyCache(), {}, fsx)).toBe('failed');
        expect(fs.readFileSync(path.join(dir, CACHE_FILE), 'utf8')).toBe(before);
        expect(fs.existsSync(path.join(dir, `${CACHE_FILE}.tmp`))).toBe(false);
        expect(Object.keys(loadUsageCache(dir).cache.files)).toEqual(Object.keys(first.files));
    });

    it('UC-3 cachedOrStale: same; grown with the same head; shrunk; mtime only changed', () => {
        const dir = tmpDir();
        const f = path.join(dir, 'c.jsonl');
        const lines = fs.readFileSync(path.join(FIXTURES, 'claude-tools.jsonl'), 'utf8').split('\n').filter(Boolean);
        fs.writeFileSync(f, `${lines.slice(0, 4).join('\n')}\n`);
        const s = summarizeFile(refOf('claude', f));
        const head = (file: string, len: number): string => headHashOf(fs.readFileSync(file).subarray(0, len));
        expect(cachedOrStale(s, refOf('claude', f), head)).toBe('cached');
        fs.appendFileSync(f, `${lines[4]}\n`);
        expect(cachedOrStale(s, refOf('claude', f), head)).toBe('resume');
        fs.writeFileSync(f, `${lines[0]}\n`);
        expect(cachedOrStale(s, refOf('claude', f), head)).toBe('full');
        fs.writeFileSync(f, `${lines.slice(0, 4).join('\n')}\n`);
        const later = new Date(s.mtimeMs + 60_000);
        fs.utimesSync(f, later, later);
        expect(refOf('claude', f).size).toBe(s.size);
        expect(cachedOrStale(s, refOf('claude', f), head)).toBe('full');
    });

    it('UC-4 axyomeLite.usage.cache false: nothing written', () => {
        const dir = path.join(tmpDir(), 'storage');
        const { fsx, writes } = recordingFs();
        expect(saveUsageCache(dir, { ...emptyCache(), files: sample() }, { enabled: false }, fsx)).toBe('off');
        expect(writes).toEqual([]);
        expect(fs.existsSync(dir)).toBe(false);
    });

    it('UC-5 the saved JSON holds no prompt or reply text from the fixtures', () => {
        const dir = tmpDir();
        const files: Record<string, FileSummary> = {};
        for (const [a, name] of [['claude', 'claude-tools.jsonl'], ['codex', 'codex-rate-limits.jsonl'], ['copilot', 'copilot-credits.jsonl']] as const) {
            const f = path.join(FIXTURES, name);
            files[f] = summarizeFile(refOf(a, f));
        }
        saveUsageCache(dir, { ...emptyCache(), files });
        const json = fs.readFileSync(path.join(dir, CACHE_FILE), 'utf8');
        const sentences = [
            'Run the unit tests of the tools repo', 'Running the tests now.', '2 failing', 'Now fix the failing assertion', 'Fixed the assertion.', 'npm test',
            'Check the rate limit handling', 'The client retries after the reset time.', 'And the second window',
            'Summarise the open pull request', 'It renames the settings page.', 'Write a test for it', 'Added settings.test.ts.', 'You are welcome.',
        ];
        for (const t of sentences) { expect(json, t).not.toContain(t); }
        expect(json).toContain('claude-model-a');
        expect(json).toContain('tools-repo');
    });
});

describe('usage cache upgrade', () => {
    it('UC-6 a valid v: 1 file (0.3.0) reads as an empty cache, reason upgraded, and is not renamed .bad', () => {
        const dir = tmpDir();
        const file = path.join(dir, CACHE_FILE);
        fs.writeFileSync(file, JSON.stringify({ v: 1, savedAt: '2026-11-30T00:00:00.000Z', files: { '/x/a.jsonl': { v: 1 } } }));
        expect(loadUsageCache(dir)).toEqual({ cache: emptyCache(), rebuilt: false, upgraded: true });
        expect(fs.existsSync(`${file}.bad`)).toBe(false);
        expect(fs.existsSync(file)).toBe(true);
        expect(saveUsageCache(dir, { ...emptyCache(), files: sample() })).toBe('saved');
        const again = loadUsageCache(dir);
        expect(again.upgraded).toBeUndefined();
        expect(again.cache.v).toBe(2);
        expect(Object.keys(again.cache.files)).toEqual(Object.keys(sample()));
    });
});
