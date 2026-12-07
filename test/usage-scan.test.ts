/** SC-1…SC-4: the usage scan, in process and in a real worker thread. */
import { build } from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import { scanUsage, type ScanProgress } from '../src/usage/scan';
import { summarizeFile, type UsageRef } from '../src/usage/summary';
import { UsageService } from '../src/usage/worker';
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
        await build({ entryPoints: [path.join(ROOT, 'src', 'usage', 'worker.ts')], outfile: worker, bundle: true, platform: 'node', format: 'cjs', target: 'node18', minify: true, logLevel: 'warning' });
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
