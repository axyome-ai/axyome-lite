/**
 * The status-line command as a program: its flags, stdin and the per-OS cache folder, around `printFromCache` and
 * `refreshCache`. `axyome-lite statusline` and the `axyome-statusline` package both start here; only the command
 * name they print in `--print-settings` and `--help`, and the arguments of their background refresh, differ.
 *
 *   <cmd> [--print-settings] [--no-color]
 *   <cmd> --refresh            the background refresh (started by the command itself; prints nothing)
 *
 * Exit code 0 every time: Claude Code blanks the line on any other code.
 */
import * as os from 'os';
import * as path from 'path';
import type { DiscoverOptions } from '../locate';
import { discoverAll } from '../locate';
import { statuslineCacheDir } from './cache-dir';
import { startDetached } from './refresh';
import { printFromCache, refreshCache } from './run';

/** Longest we wait for stdin to end. Claude Code writes its JSON and closes stdin at once. */
export const STDIN_WAIT_MS = 1000;

export interface StatuslineProcess {
    out(s: string): void;
    err(s: string): void;
    /** Reads stdin to its end; '' when stdin is a terminal or absent. */
    readStdin(): Promise<string>;
    env: Record<string, string | undefined>;
    platform: string;
    home: string;
    /** stdout is a terminal: colours are shown only then (and never with --no-color or NO_COLOR). */
    outIsTTY: boolean;
    discover?: DiscoverOptions;
    now?: () => number;
    offsetMin?: number;
    /** Starts `<this command> --refresh` in the background. */
    startRefresh?: () => void;
}

export function settingsSnippet(command: string): string {
    return `${JSON.stringify({ statusLine: { type: 'command', command } }, null, 2)}\n`;
}

export function statuslineHelp(command: string): string {
    return [
        `${command}: one line for Claude Code's status line with today's prompts and tokens across Copilot,`,
        'Claude Code and Codex, the context used by this session and the live Codex limit. Counts only, local only.',
        '',
        `  ${command} [--no-color]          read Claude Code's JSON on stdin, print the line`,
        `  ${command} --print-settings      print the lines to add to ~/.claude/settings.json`,
        '',
        'The line comes from a small cache; when it is older than 30 seconds the line ends with "~" and the chats',
        'changed today are read again in the background.',
        '',
    ].join('\n');
}

export async function statuslineMain(command: string, argv: readonly string[], p: StatuslineProcess): Promise<0> {
    const args = [...argv];
    if (args.includes('--help') || args.includes('-h')) { p.out(statuslineHelp(command)); return 0; }
    if (args.includes('--print-settings')) {
        p.out(settingsSnippet(command));
        if (command === 'axyome-statusline') { p.out('Install it first: npm install -g axyome-statusline\n'); }
        return 0;
    }
    const cacheDir = statuslineCacheDir(p.env, p.platform, p.home);
    if (args.includes('--refresh')) {
        try {
            await refreshCache({
                cacheDir, now: p.now, offsetMin: p.offsetMin,
                discover: () => discoverAll({ home: p.home, env: p.env, platform: p.platform, ...p.discover }),
            });
        } catch (e) { p.err(`${command}: refresh: ${(e as Error).message}\n`); }
        return 0;
    }
    const noColor = args.includes('--no-color') || (p.env.NO_COLOR !== undefined && p.env.NO_COLOR !== '');
    let stdin = '';
    try { stdin = await p.readStdin(); } catch (e) { p.err(`${command}: stdin: ${(e as Error).message}\n`); }
    return printFromCache({
        stdin, out: p.out, err: p.err, cacheDir, now: p.now, offsetMin: p.offsetMin,
        color: p.outIsTTY && !noColor,
        startRefresh: p.startRefresh,
    });
}

/** Reads a stream to its end, or until `waitMs` passes; '' for a terminal. */
export function readAll(stream: NodeJS.ReadableStream & { isTTY?: boolean; destroy(): void }, waitMs = STDIN_WAIT_MS): Promise<string> {
    if (stream.isTTY) { return Promise.resolve(''); }
    return new Promise((resolve) => {
        const chunks: Buffer[] = [];
        let done = false;
        const finish = (ended: boolean): void => {
            if (done) { return; }
            done = true;
            clearTimeout(timer);
            stream.removeAllListeners('data');
            // A stdin that never ends would keep this process alive after the line is printed.
            if (!ended) { stream.destroy(); }
            resolve(Buffer.concat(chunks).toString('utf8'));
        };
        const timer = setTimeout(() => finish(false), waitMs);
        stream.on('data', (c: Buffer | string) => { chunks.push(typeof c === 'string' ? Buffer.from(c) : c); });
        stream.once('end', () => finish(true));
        stream.once('error', () => finish(false));
    });
}

/** This process as a StatuslineProcess; `refreshArgs` restart this same script as the background refresh. */
export function nodeProcess(refreshArgs: readonly string[]): StatuslineProcess {
    const script = process.argv[1];
    return {
        out: (s) => { process.stdout.write(s); },
        err: (s) => { process.stderr.write(s); },
        readStdin: () => readAll(process.stdin),
        env: process.env,
        platform: process.platform,
        home: os.homedir(),
        outIsTTY: process.stdout.isTTY === true,
        discover: { extraVsCodeUserDirs: (process.env.AXYOME_LITE_EXTRA_DIRS ?? '').split(path.delimiter).filter(Boolean) },
        startRefresh: script ? () => startDetached(process.execPath, script, refreshArgs) : undefined,
    };
}
