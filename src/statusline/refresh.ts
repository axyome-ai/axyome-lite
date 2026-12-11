/**
 * The status line's background refresh: one lock file so that only one refresh runs at a time, and the detached
 * start. The lock holds the refresh's process id and start time; a lock whose process is gone, or older than
 * LOCK_STALE_MS, is taken over (a refresh that was killed never removes its lock).
 */
import { spawn as nodeSpawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

export const LOCK_FILE = 'statusline-refresh.lock';

/** Longest a refresh is trusted to run; its lock is taken over after this. */
export const LOCK_STALE_MS = 120_000;

export type LockFs = Pick<typeof fs, 'openSync' | 'writeSync' | 'closeSync' | 'readFileSync' | 'unlinkSync' | 'mkdirSync'>;

export interface Lock { file: string }

/** Whether a process id is alive: `kill(pid, 0)` sends nothing, it only checks. */
export function pidAlive(pid: number): boolean {
    try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export interface TakeOptions { now: number; pid: number; alive?: (pid: number) => boolean; fsx?: LockFs }

/** Takes the lock in `dir`; undefined when a live refresh holds it. */
export function takeRefreshLock(dir: string, o: TakeOptions): Lock | undefined {
    const fsx = o.fsx ?? fs;
    const file = path.join(dir, LOCK_FILE);
    fsx.mkdirSync(dir, { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const fd = fsx.openSync(file, 'wx');
            try { fsx.writeSync(fd, JSON.stringify({ pid: o.pid, at: o.now })); } finally { fsx.closeSync(fd); }
            return { file };
        } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'EEXIST') { throw e; }
        }
        let held: { pid?: unknown; at?: unknown } = {};
        try { held = JSON.parse(String(fsx.readFileSync(file, 'utf8'))) as typeof held; } catch { /* unreadable: treated as stale */ }
        const live = typeof held.pid === 'number' && typeof held.at === 'number'
            && o.now - held.at < LOCK_STALE_MS && (o.alive ?? pidAlive)(held.pid);
        if (live) { return undefined; }
        try { fsx.unlinkSync(file); } catch { /* another refresh took it over first: the next attempt sees its lock */ }
    }
    return undefined;
}

export function releaseRefreshLock(lock: Lock, fsx: LockFs = fs): void {
    try { fsx.unlinkSync(lock.file); } catch { /* already gone */ }
}

export type SpawnFn = (command: string, args: readonly string[], options: { detached: true; stdio: 'ignore'; windowsHide: true }) => { unref(): void };

/**
 * Starts `<node> <script> <args>` detached, with its output ignored, and does not wait for it. It is a separate
 * process group, so Claude Code stopping this update does not stop the refresh.
 */
export function startDetached(execPath: string, script: string, args: readonly string[], spawn: SpawnFn = nodeSpawn as unknown as SpawnFn): void {
    spawn(execPath, [script, ...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}
