/**
 * The `statusline` command for Claude Code, in two parts:
 *
 * - `printFromCache`: what Claude Code runs on every update. It reads the cache and prints one line, and never lists
 *   or opens a chat file, so it costs a Node start and one small JSON read. Exit code 0 every time (Claude Code blanks
 *   the line on a non-zero exit or on no output). When the cache is older than STALE_MS, the line ends with "~" and a
 *   background refresh is started; the refresh itself exits at once when another one is running.
 * - `refreshCache`: the background refresh. It lists the chats, keeps those changed today, reads them with no time
 *   limit and saves the cache after each file it reads (at most once a second), so a refresh that is stopped half way
 *   keeps what it read. It runs in its own process, so Claude Code cancelling an update does not stop it.
 *
 * Errors go to stderr only (the refresh is started with its output ignored).
 */
import { discoverAll, type Discovery } from '../locate';
import { emptyCache, loadUsageCache, saveUsageCache, type CacheFs } from '../usage/cache';
import { scanUsage, usageRefs } from '../usage/scan';
import { statusFigures } from '../usage/status-figures';
import type { FileSummary, SummaryIo } from '../usage/summary';
import { EMPTY_LINE, formatPendingLine, formatStatusLine } from './format';
import { parseStatusInput } from './input';
import { releaseRefreshLock, takeRefreshLock, type LockFs } from './refresh';
import { todayRefs } from './today';

/** A cache older than this is shown with "~" and starts a refresh. */
export const STALE_MS = 30_000;

/** The refresh saves its progress at most this often (and once at the end). */
export const SAVE_EVERY_MS = 1000;

export interface PrintIo {
    /** Everything read from stdin ('' when there was none). */
    stdin: string;
    out(s: string): void;
    err(s: string): void;
    cacheDir: string;
    now?: () => number;
    /** Zone offset east of UTC in minutes; without it, this machine's zone. */
    offsetMin?: number;
    color?: boolean;
    cacheFs?: CacheFs;
    /** Starts the background refresh; called only when the cache is stale. */
    startRefresh?: () => void;
}

export async function printFromCache(io: PrintIo): Promise<0> {
    const now = (io.now ?? Date.now)();
    try {
        const input = parseStatusInput(io.stdin);
        const cache = loadUsageCache(io.cacheDir, io.cacheFs).cache;
        const at = cache.refreshedAt ? Date.parse(cache.refreshedAt) : NaN;
        const stale = !Number.isFinite(at) || now - at > STALE_MS;
        const line = Number.isFinite(at)
            ? formatStatusLine(statusFigures(Object.values(cache.files), now, io.offsetMin), input, { stale, color: io.color })
            // Never refreshed: no figure rather than a false 0.
            : formatPendingLine(input, { color: io.color });
        io.out(`${line}\n`);
        if (stale) {
            try { io.startRefresh?.(); } catch (e) { io.err(`axyome-lite statusline: refresh: ${(e as Error).message}\n`); }
        }
    } catch (e) {
        io.err(`axyome-lite statusline: ${(e as Error).message}\n`);
        io.out(`${EMPTY_LINE}\n`);
    }
    return 0;
}

export interface RefreshIo {
    cacheDir: string;
    now?: () => number;
    offsetMin?: number;
    discover?: () => Promise<Pick<Discovery, 'sessions' | 'claudeSubagents'>>;
    stat?: (file: string) => { size: number } | undefined;
    summaryIo?: SummaryIo;
    headHash?: (file: string, len: number) => string | undefined;
    cacheFs?: CacheFs;
    lockFs?: LockFs;
    /** This process's id, for the lock (tests). */
    pid?: number;
    /** Whether a process id is alive (tests). */
    alive?: (pid: number) => boolean;
}

/**
 * Reads today's chat files into the cache. Returns 'done', or 'busy' when another refresh holds the lock.
 * A failure after the lock was taken is thrown; the lock is released either way.
 */
export async function refreshCache(io: RefreshIo): Promise<'done' | 'busy'> {
    const clock = io.now ?? Date.now;
    const lock = takeRefreshLock(io.cacheDir, { now: clock(), pid: io.pid ?? process.pid, alive: io.alive, fsx: io.lockFs });
    if (!lock) { return 'busy'; }
    try {
        const d = await (io.discover ?? (() => discoverAll()))();
        const refs = todayRefs(usageRefs(d, io.stat), clock(), io.offsetMin);
        const prev = loadUsageCache(io.cacheDir, io.cacheFs).cache;
        const cached = prev.files;
        // Only today's files are kept: a cached summary of a file that is not today's any more is dropped.
        const files: Record<string, FileSummary> = {};
        for (const r of refs) { if (cached[r.file]) { files[r.file] = cached[r.file]; } }
        // A save during the refresh keeps the last refresh time, so the line stays "~" until this one ends.
        const save = (refreshedAt = prev.refreshedAt): void => {
            saveUsageCache(io.cacheDir, { ...emptyCache(), files, ...(refreshedAt ? { refreshedAt } : {}) }, { now: clock }, io.cacheFs);
        };
        let lastSave = clock();
        await scanUsage(refs, cached, {
            io: io.summaryIo,
            headHash: io.headHash,
            yieldEvery: 0,
            onSummary: (s) => {
                files[s.file] = s;
                if (clock() - lastSave >= SAVE_EVERY_MS) { save(); lastSave = clock(); }
            },
        });
        save(new Date(clock()).toISOString());
        return 'done';
    } finally {
        releaseRefreshLock(lock, io.lockFs);
    }
}
