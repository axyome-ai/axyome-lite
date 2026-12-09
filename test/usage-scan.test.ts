/** SC-1…SC-4: the usage scan, in process and in a real worker thread. */
import { build } from 'esbuild';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import type { Worker } from 'worker_threads';
import { beforeAll, describe, expect, it } from 'vitest';
import { scanUsage, type ScanProgress } from '../src/usage/scan';
import { summarizeFile, type UsageRef } from '../src/usage/summary';
import { runWorker, UsageService, WORKER_KIND, type WorkerOut } from '../src/usage/worker';
import { FIXTURES, tmpDir } from './helpers';

const ROOT = path.join(__dirname, '..');

function refs(): UsageRef[] {
    const one = (assistant: UsageRef['assistant'], name: string, id: string, mtimeMs: number): UsageRef => {
        const file = path.join(FIXTURES, name);
        return { assistant, id, file, size: fs.statSync(file).size, mtimeMs };
    };
    return [one('claude', 'claude-tools.jsonl', 'claude:tools', 3000), one('codex', 'codex-rate-limits.jsonl', 'codex:limits', 2000), one('copilot', 'copilot-credits.jsonl', 'copilot:credits', 1000)];
}

describe('scanUsage', () => {
    it('SC-1 three refs, empty cache: three summaries; progress 1/3, 2/3, 3/3', async () => {
        const progress: ScanProgress[] = [];
        const r = await scanUsage(refs(), {}, { onProgress: (p) => progress.push(p) });
        expect(Object.keys(r.files)).toHaveLength(3);
        expect(r.read).toBe(3);
        expect(progress.map((p) => `${p.done}/${p.total}`)).toEqual(['1/3', '2/3', '3/3']);
        for (const ref of refs()) { expect(r.files[ref.file]).toEqual(summarizeFile(ref)); }
    });

    it('SC-2 a second run over unchanged files reads none of them', async () => {
        const first = await scanUsage(refs(), {});
        const reads: string[] = [];
        const r = await scanUsage(refs(), first.files, {
            io: { readFile: (f) => { reads.push(f); return fs.readFileSync(f); }, readRange: (f, a, b) => { reads.push(f); return fs.readFileSync(f).subarray(a, b); } },
            headHash: (f) => { reads.push(f); return undefined; },
        });
        expect(reads).toEqual([]);
        expect(r.read).toBe(0);
        expect(r.fromCache).toBe(3);
        expect(r.files).toEqual(first.files);
    });

    it('SC-3 an abort after the first file: one summary, no exception', async () => {
        let aborted = false;
        const r = await scanUsage(refs(), {}, { signal: { get aborted() { return aborted; } }, onSummary: () => { aborted = true; } });
        expect(r.aborted).toBe(true);
        expect(Object.keys(r.files)).toHaveLength(1);
    });
});

describe('UsageService with a real worker', () => {
    let worker = '';
    beforeAll(async () => {
        // The same entry and options as scripts/build.mjs, written to a temporary folder (other tests rebuild dist/).
        worker = path.join(tmpDir('lite-worker-'), 'usage-worker.js');
        await build({ entryPoints: [path.join(ROOT, 'src', 'usage', 'worker-main.ts')], outfile: worker, bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true, logLevel: 'warning' });
    }, 60_000);

    it('SC-4 the worker gives the same summaries as SC-1, and the cache then serves them', async () => {
        const dir = tmpDir('lite-storage-');
        const svc = new UsageService({ storageDir: dir, workerPath: worker, cacheEnabled: () => true, log: (l) => { throw new Error(l); } });
        const progress: ScanProgress[] = [];
        const r = await svc.summaries(refs(), (p) => progress.push(p));
        expect(r.read).toBe(3);
        const expected = await scanUsage(refs(), {});
        expect(Object.fromEntries(r.files.map((f) => [f.file, f]))).toEqual(expected.files);
        expect(progress.at(-1)).toEqual({ done: 3, total: 3, fromCache: 0 });
        const again = await new UsageService({ storageDir: dir, workerPath: worker, cacheEnabled: () => true }).summaries(refs());
        expect(again.read).toBe(0);
        expect(again.fromCache).toBe(3);
    }, 60_000);
});

/** A worker the test drives by hand: what it "posts" is emitted on `message`. */
class FakeWorker extends EventEmitter {
    terminated = false;
    terminate(): Promise<number> { this.terminated = true; return Promise.resolve(0); }
}

describe('UsageService progress (PB-3)', () => {
    it('PB-T5 a caller that joins a running quiet scan gets its progress at once and every later one', async () => {
        const w = new FakeWorker();
        const svc = new UsageService({ storageDir: tmpDir('lite-storage-'), workerPath: 'fake', cacheEnabled: () => false, createWorker: () => w as unknown as Worker });
        // The status bar's scan: quiet, no progress callback.
        const first = svc.summaries(refs(), undefined, { quiet: true });
        await new Promise((r) => setImmediate(r));
        w.emit('message', { type: 'progress', progress: { done: 1, total: 3, fromCache: 0 } });
        // The dashboard opens while it runs.
        const seen: string[] = [];
        const second = svc.summaries(refs(), (p) => seen.push(`${p.done}/${p.total}`));
        expect(seen).toEqual(['1/3']);
        w.emit('message', { type: 'progress', progress: { done: 2, total: 3, fromCache: 0 } });
        w.emit('message', { type: 'progress', progress: { done: 3, total: 3, fromCache: 0 } });
        w.emit('message', { type: 'done', files: {}, read: 3, fromCache: 0, aborted: false });
        const [a, b] = await Promise.all([first, second]);
        expect(seen).toEqual(['1/3', '2/3', '3/3']);
        expect(b).toBe(a);
        // No listener is left: a later scan does not call the old callback.
        const w2 = new FakeWorker();
        const svc2 = svc as unknown as { opts: { createWorker: () => FakeWorker } };
        svc2.opts.createWorker = () => w2;
        const third = svc.summaries(refs());
        await new Promise((r) => setImmediate(r));
        w2.emit('message', { type: 'progress', progress: { done: 1, total: 3, fromCache: 0 } });
        w2.emit('message', { type: 'done', files: {}, read: 3, fromCache: 0, aborted: false });
        await third;
        expect(seen).toEqual(['1/3', '2/3', '3/3']);
    });

    it('PB-T6 runWorker in quiet mode posts throttled progress, the last one, and no per-file summary', async () => {
        const many: UsageRef[] = Array.from({ length: 50 }, (_, i) => ({ ...refs()[i % 3], id: `x:${i}` }));
        // A clock that stands still: within one 250 ms window only the first and the last progress are posted.
        const posts: WorkerOut[] = [];
        await runWorker({ kind: WORKER_KIND, refs: many, cached: {}, quiet: true }, (m) => posts.push(m), () => undefined, () => 1000);
        expect(posts.filter((m) => m.type === 'summary')).toHaveLength(0);
        expect(posts.filter((m) => m.type === 'progress').map((m) => (m.type === 'progress' ? `${m.progress.done}/${m.progress.total}` : ''))).toEqual(['1/50', '50/50']);
        expect(posts.at(-1)?.type).toBe('done');
        // A clock moving 100 ms per file: one post every third file (≤ 4 a second), plus the last.
        const posts2: WorkerOut[] = [];
        let t = 0;
        await runWorker({ kind: WORKER_KIND, refs: many, cached: {}, quiet: true }, (m) => posts2.push(m), () => undefined, () => (t += 100));
        const done2 = posts2.filter((m) => m.type === 'progress').map((m) => (m.type === 'progress' ? m.progress.done : 0));
        expect(done2[0]).toBe(1);
        expect(done2.at(-1)).toBe(50);
        for (let i = 1; i < done2.length - 1; i++) { expect(done2[i] - done2[i - 1]).toBe(3); }
    });
});
