/**
 * `axyome-statusline`: the Axyome Lite status line for Claude Code, as its own small command. It is built from the
 * Axyome Lite source (one bundle, no dependencies), so it prints the same line as `axyome-lite statusline`.
 */
import { nodeProcess, statuslineMain, type StatuslineProcess } from '../../src/statusline/main';

declare const __STATUSLINE_VERSION__: string | undefined;
export const VERSION = typeof __STATUSLINE_VERSION__ === 'string' ? __STATUSLINE_VERSION__ : '0.0.0-dev';

export const COMMAND = 'axyome-statusline';

export function runStatuslineCli(argv: readonly string[], p: StatuslineProcess): Promise<0> {
    if (argv[0] === '--version' || argv[0] === '-v') { p.out(`${VERSION}\n`); return Promise.resolve(0); }
    return statuslineMain(COMMAND, argv, p);
}

/* istanbul ignore next: process entry */
if (require.main === module) {
    void runStatuslineCli(process.argv.slice(2), nodeProcess(['--refresh'])).then((code) => { process.exitCode = code; });
}
