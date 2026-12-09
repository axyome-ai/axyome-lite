/**
 * The usage scan off the extension host thread.
 *
 * Worker side: dist/usage-worker.js lists the chats itself when it is given the listing options (so a scan always sees
 * the chats and turns written since VS Code started, and the blocking listing stays off the extension host), runs
 * scanUsage over those refs and posts the listing, progress, each summary it reads and finally every summary. Host side: UsageService loads the cache, runs one worker at a time, can abort it, and
 * saves the cache. Without a worker file (tests from source) or when the worker fails, the scan runs in process.
 */
import { Worker } from 'worker_threads';
import { deleteUsageCache, emptyCache, loadUsageCache, saveUsageCache, type CacheFs, type Loaded } from './cache';
import { discoverAll, type Discovery, type DiscoverOptions } from '../locate';
import { scanUsage, usageRefs, type ScanProgress } from './scan';
import type { FileSummary, UsageRef } from './summary';

export const WORKER_KIND = 'axyome-lite-usage';

/**
 * `quiet`: no per-file posts (the status bar's scans, LD-7). Progress is posted in every mode, at most every
 * `PROGRESS_EVERY_MS` plus the last one, so a dashboard that joins a quiet scan can show it (PB-3).
 */
/** The listing options, as plain data so they cross the thread boundary. */
export type DiscoverInput = Pick<DiscoverOptions, 'extraVsCodeUserDirs' | 'codexHomeSetting' | 'home' | 'platform' | 'env'>;
/** `discover`: list the chats first and scan that listing (`refs` is then ignored). */
export type WorkerIn = { kind: typeof WORKER_KIND; refs: UsageRef[]; discover?: DiscoverInput; cached: Record<string, FileSummary>; quiet?: boolean };
export type WorkerOut =
    | { type: 'listing'; discovery: Discovery }
    | { type: 'progress'; progress: ScanProgress }
    | { type: 'summary'; summary: FileSummary }
    | { type: 'done'; files: Record<string, FileSummary>; read: number; fromCache: number; aborted: boolean };

export const PROGRESS_EVERY_MS = 250;

/** The worker body (exported for tests); `post` and `onAbort` are the port. */
export async function runWorker(input: WorkerIn, post: (m: WorkerOut) => void, onAbort: (fn: () => void) => void, now: () => number = Date.now): Promise<void> {
    let aborted = false;
    onAbort(() => { aborted = true; });
    let last = -Infinity;
    let refs = input.refs;
    if (input.discover) {
        const discovery = await discoverAll(input.discover);
        post({ type: 'listing', discovery });
        refs = usageRefs(discovery);
    }
    const res = await scanUsage(refs, input.cached, {
        signal: { get aborted() { return aborted; } },
        onProgress: (progress: ScanProgress) => {
            const t = now();
            if (progress.done >= progress.total || t - last >= PROGRESS_EVERY_MS) { last = t; post({ type: 'progress', progress }); }
        },
        ...(input.quiet ? {} : { onSummary: (summary: FileSummary) => post({ type: 'summary', summary }) }),
    });
    post({ type: 'done', ...res });
}

// The thread's own start-up is in worker-main.ts (the bundle's entry), so this module's host side stays out of it.

export interface UsageScan {
    files: FileSummary[];
    read: number;
    fromCache: number;
    /**
     * 'rebuilt' (a bad cache was set aside), 'upgraded' (a 0.3.0 cache was read again once), 'not-cached' (the cache
     * could not be written), 'off' (setting false).
     */
    cacheNote?: 'rebuilt' | 'upgraded' | 'not-cached' | 'off';
    savedAt: number;
    aborted: boolean;
}

export interface UsageServiceOptions {
    storageDir: string;
    /** dist/usage-worker.js; undefined → in process. */
    workerPath?: string;
    cacheEnabled: () => boolean;
    log?: (line: string) => void;
    now?: () => number;
    fs?: CacheFs;
    createWorker?: (file: string, data: WorkerIn) => Worker;
    /** When set, every scan lists the chats again first (#382), in the worker, and reports that listing. */
    discover?: () => DiscoverInput;
    /** The fresh listing of a scan, before its figures. */
    onListing?: (discovery: Discovery) => void;
}

/** One scan at a time; the last result is kept until the next `summaries` call with new refs. */
export class UsageService {
    private running: Promise<UsageScan> | undefined;
    private worker: Worker | undefined;
    private partial: Record<string, FileSummary> = {};
    private base: Record<string, FileSummary> = {};
    private stopping = false;
    private readonly listeners = new Set<(scan: UsageScan) => void>();
    private last: UsageScan | undefined;
    /** The running scan's progress callbacks: its starter's and every caller's that joined it (cleared at its end). */
    private readonly callers = new Set<(p: ScanProgress, partial: FileSummary[]) => void>();
    /** Follow every scan's progress, whoever started it (the status bar, PB-4). */
    private readonly watchers = new Set<(p: ScanProgress) => void>();
    private lastProgress: ScanProgress | undefined;
    private started = 0;

    constructor(private readonly opts: UsageServiceOptions) {}

    /** Called after every completed scan, whoever started it (the status bar follows the dashboard's scans). */
    onDidScan(listener: (scan: UsageScan) => void): { dispose(): void } {
        this.listeners.add(listener);
        return { dispose: () => { this.listeners.delete(listener); } };
    }

    /** Called on every scan's progress, whoever started it. */
    onDidProgress(watcher: (p: ScanProgress) => void): { dispose(): void } {
        this.watchers.add(watcher);
        return { dispose: () => { this.watchers.delete(watcher); } };
    }

    /** When the running scan started (ms), for the time left; undefined when none runs. */
    get startedAt(): number | undefined { return this.running ? this.started : undefined; }

    /** The running scan's last progress, if one runs. */
    get progress(): ScanProgress | undefined { return this.running ? this.lastProgress : undefined; }

    /** The last completed scan, if any. */
    get lastScan(): UsageScan | undefined { return this.last; }

    /** Deletes the cache (the page's Rebuild). */
    rebuild(): void { deleteUsageCache(this.opts.storageDir, this.opts.fs); }

    /**
     * Summaries for `refs`, read from the cache where unchanged. Concurrent calls share one scan, and a caller that
     * joins a running scan gets its last progress at once and every later one.
     */
    summaries(refs: readonly UsageRef[], onProgress?: (p: ScanProgress, partial: FileSummary[]) => void, opts: { quiet?: boolean } = {}): Promise<UsageScan> {
        if (onProgress) { this.callers.add(onProgress); }
        if (this.running) {
            if (onProgress && this.lastProgress) { onProgress(this.lastProgress, this.current()); }
            return this.running;
        }
        this.lastProgress = undefined;
        this.started = this.opts.now?.() ?? Date.now();
        this.running = this.run(refs, opts.quiet === true)
            .then((scan) => {
                this.last = scan;
                for (const l of [...this.listeners]) { try { l(scan); } catch { /* a listener never breaks the scan */ } }
                return scan;
            })
            .finally(() => { this.running = undefined; this.lastProgress = undefined; this.callers.clear(); });
        return this.running;
    }

    private current(): FileSummary[] { return Object.values({ ...this.base, ...this.partial }); }

    private async run(refs: readonly UsageRef[], quiet: boolean): Promise<UsageScan> {
        this.stopping = false;
        const enabled = this.opts.cacheEnabled();
        const loaded: Loaded = enabled ? loadUsageCache(this.opts.storageDir, this.opts.fs) : { cache: emptyCache(), rebuilt: false };
        const cached = loaded.cache.files;
        const keep = (files: Iterable<string>): void => {
            const wanted = new Set(files);
            this.base = Object.fromEntries(Object.entries(cached).filter(([f]) => wanted.has(f)));
        };
        keep(refs.map((r) => r.file));
        this.partial = {};
        const discover = this.opts.discover?.();
        const listing = (d: Discovery): void => {
            keep([...d.sessions.map((x) => x.file), ...d.claudeSubagents.map((x) => x.file)]);
            try { this.opts.onListing?.(d); } catch { /* a listener never breaks the scan */ }
        };
        const progress = (p: ScanProgress): void => {
            this.lastProgress = p;
            for (const c of [...this.callers]) { try { c(p, this.current()); } catch { /* a caller never breaks the scan */ } }
            for (const w of [...this.watchers]) { try { w(p); } catch { /* a watcher never breaks the scan */ } }
        };
        let res: { files: Record<string, FileSummary>; read: number; fromCache: number; aborted: boolean };
        try {
            res = this.opts.workerPath ? await this.viaWorker(refs, cached, progress, quiet, discover, listing) : await this.inProcess(refs, cached, progress, discover, listing);
        } catch (e) {
            this.opts.log?.(`usage scan: worker failed (${(e as Error).message}); scanning in process`);
            res = await this.inProcess(refs, cached, progress, discover, listing);
        }
        // A complete scan drops files that are gone; an aborted one keeps what was there and adds what was read.
        const files = res.aborted ? { ...cached, ...res.files } : res.files;
        const saved = saveUsageCache(this.opts.storageDir, { ...emptyCache(), files }, { enabled, now: this.opts.now }, this.opts.fs);
        if (saved === 'failed') { this.opts.log?.('usage scan: the cache could not be written'); }
        const cacheNote = !enabled ? 'off' : saved === 'failed' ? 'not-cached' : loaded.rebuilt ? 'rebuilt' : loaded.upgraded ? 'upgraded' : undefined;
        return { files: Object.values(res.files), read: res.read, fromCache: res.fromCache, savedAt: this.opts.now?.() ?? Date.now(), aborted: res.aborted, ...(cacheNote ? { cacheNote } : {}) };
    }

    private async inProcess(refs: readonly UsageRef[], cached: Record<string, FileSummary>, progress: (p: ScanProgress) => void, discover?: DiscoverInput, listing?: (d: Discovery) => void) {
        const self = this;
        if (discover) {
            const d = await discoverAll(discover);
            listing?.(d);
            refs = usageRefs(d);
        }
        return scanUsage(refs, cached, {
            signal: { get aborted() { return self.stopping; } },
            onProgress: progress,
            onSummary: (s) => { this.partial[s.file] = s; },
        });
    }

    private viaWorker(refs: readonly UsageRef[], cached: Record<string, FileSummary>, progress: (p: ScanProgress) => void, quiet: boolean, discover?: DiscoverInput, listing?: (d: Discovery) => void) {
        return new Promise<{ files: Record<string, FileSummary>; read: number; fromCache: number; aborted: boolean }>((resolve, reject) => {
            const data: WorkerIn = { kind: WORKER_KIND, refs: discover ? [] : [...refs], cached, ...(discover ? { discover } : {}), ...(quiet ? { quiet: true } : {}) };
            const w = (this.opts.createWorker ?? ((f, d) => new Worker(f, { workerData: d })))(this.opts.workerPath as string, data);
            this.worker = w;
            let settled = false;
            const finish = (fn: () => void): void => { if (!settled) { settled = true; this.worker = undefined; fn(); } };
            w.on('message', (m: WorkerOut) => {
                if (m.type === 'listing') { listing?.(m.discovery); } else if (m.type === 'progress') { progress(m.progress); } else if (m.type === 'summary') { this.partial[m.summary.file] = m.summary; } else if (m.type === 'done') {
                    finish(() => resolve({ files: m.files, read: m.read, fromCache: m.fromCache, aborted: m.aborted }));
                    void w.terminate();
                }
            });
            w.on('error', (e) => finish(() => reject(e)));
            w.on('exit', (code) => finish(() => {
                // Terminated by abort(): keep what was read so far.
                if (this.stopping) { resolve({ files: { ...this.partial }, read: Object.keys(this.partial).length, fromCache: 0, aborted: true }); } else { reject(new Error(`worker exited with code ${code}`)); }
            }));
        });
    }

    get scanning(): boolean { return this.running !== undefined; }

    /** Stops a running scan (the panel was closed); the summaries read so far are saved by the scan's own end. */
    abort(): void {
        if (!this.running) { return; }
        this.stopping = true;
        const w = this.worker;
        if (w) { void w.terminate(); }
    }
}
