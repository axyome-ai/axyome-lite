/**
 * The usage cache: one JSON file of FileSummary objects in the extension's own storage.
 * Derived and rebuildable: deleting it costs one scan. Written atomically: temp file + fsync, the previous file copied
 * to `.bak`, then a rename over the old file. A file that cannot be read or has an unknown `v` is renamed `.bad`.
 * A valid file of an older version (v1, 0.3.0) is not set aside: it is ignored once (`upgraded`) and overwritten by
 * the next save (0.4.0 summaries add the edited files, LD-6).
 */
import * as fs from 'fs';
import * as path from 'path';
import { HEAD_BYTES, SUMMARY_V, type FileSummary, type UsageRef } from './summary';

export const CACHE_FILE = 'usage-cache-v1.json';

export interface UsageCache {
    v: 2;
    savedAt: string;
    files: Record<string, FileSummary>;
    /** The Claude Code status line: when its background refresh last read every file changed today (ISO). */
    refreshedAt?: string;
}
/** Cache versions written by earlier releases: read as `upgraded`, never as bad. */
export const OLDER_CACHE_V: readonly number[] = [1];

export type CacheFs = Pick<typeof fs, 'readFileSync' | 'writeFileSync' | 'renameSync' | 'copyFileSync' | 'existsSync' | 'mkdirSync' | 'unlinkSync' | 'openSync' | 'fsyncSync' | 'closeSync'>;

export const emptyCache = (): UsageCache => ({ v: SUMMARY_V, savedAt: new Date(0).toISOString(), files: {} });

export interface Loaded { cache: UsageCache; rebuilt: boolean; upgraded?: boolean }

function valid(x: unknown): x is UsageCache {
    if (!x || typeof x !== 'object') { return false; }
    const c = x as Partial<UsageCache>;
    return c.v === SUMMARY_V && typeof c.files === 'object' && c.files !== null && !Array.isArray(c.files);
}

/** The cache in `dir`, or an empty one. `rebuilt` is true when a bad file was set aside as `.bad`. */
export function loadUsageCache(dir: string, fsx: CacheFs = fs): Loaded {
    const file = path.join(dir, CACHE_FILE);
    for (const f of [file, `${file}.bak`]) {
        if (!fsx.existsSync(f)) { continue; }
        let parsed: unknown;
        try { parsed = JSON.parse(String(fsx.readFileSync(f, 'utf8'))); } catch { parsed = undefined; }
        if (valid(parsed)) { return { cache: parsed, rebuilt: false }; }
        const v = parsed && typeof parsed === 'object' ? (parsed as { v?: unknown }).v : undefined;
        if (typeof v === 'number' && OLDER_CACHE_V.includes(v)) { return { cache: emptyCache(), rebuilt: false, upgraded: true }; }
        try { fsx.renameSync(f, `${f}.bad`); } catch { /* read-only storage: start empty anyway */ }
        return { cache: emptyCache(), rebuilt: true };
    }
    return { cache: emptyCache(), rebuilt: false };
}

export interface SaveOptions { enabled?: boolean; now?: () => number }

/** Writes the cache. Returns 'saved', 'off' (setting false) or 'failed' (storage not writable). */
export function saveUsageCache(dir: string, cache: UsageCache, opts: SaveOptions = {}, fsx: CacheFs = fs): 'saved' | 'off' | 'failed' {
    if (opts.enabled === false) { return 'off'; }
    const file = path.join(dir, CACHE_FILE);
    const tmp = `${file}.tmp`;
    try {
        fsx.mkdirSync(dir, { recursive: true });
        const body = JSON.stringify({ ...cache, v: SUMMARY_V, savedAt: new Date(opts.now?.() ?? Date.now()).toISOString() });
        const fd = fsx.openSync(tmp, 'w');
        try {
            fsx.writeFileSync(fd, body, 'utf8');
            fsx.fsyncSync(fd);
        } finally { fsx.closeSync(fd); }
        if (fsx.existsSync(file)) { fsx.copyFileSync(file, `${file}.bak`); }
        fsx.renameSync(tmp, file);
        return 'saved';
    } catch {
        try { if (fsx.existsSync(tmp)) { fsx.unlinkSync(tmp); } } catch { /* nothing more to do */ }
        return 'failed';
    }
}

/** Deletes the cache and its backup (the page's "Rebuild"). */
export function deleteUsageCache(dir: string, fsx: CacheFs = fs): void {
    const file = path.join(dir, CACHE_FILE);
    for (const f of [file, `${file}.bak`]) {
        try { if (fsx.existsSync(f)) { fsx.unlinkSync(f); } } catch { /* the scan rebuilds it anyway */ }
    }
}

/**
 * Whether a cached summary can be used for `ref`:
 *   'cached'  same size and mtime;
 *   'resume'  a Claude Code file that only grew (same bytes at its start), so only the new bytes are read;
 *   'full'    anything else (shrunk, rewritten, mtime changed alone, another assistant grown).
 */
export function cachedOrStale(cached: FileSummary | undefined, ref: UsageRef, headHash: (file: string, len: number) => string | undefined): 'cached' | 'resume' | 'full' {
    if (!cached || cached.v !== SUMMARY_V || cached.skipped === 'unreadable') { return 'full'; }
    if (cached.size === ref.size && cached.mtimeMs === ref.mtimeMs) { return 'cached'; }
    if (ref.assistant !== 'claude' || ref.size <= cached.size || cached.headLen > HEAD_BYTES) { return 'full'; }
    return headHash(ref.file, cached.headLen) === cached.headHash ? 'resume' : 'full';
}
