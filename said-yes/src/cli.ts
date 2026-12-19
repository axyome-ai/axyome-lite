/**
 * `said-yes [--card] [-o folder] [--json] [--dir folder] [--force]` and `said-yes check`.
 * Exit codes: 0 ok · 1 usage · 2 no chats, or too few replies to check · 3 cannot read or save · 4 refused.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as readline from 'readline';
import { findClaudeSessions } from '../../src/locate/claude';
import { exportTargetProblem } from '../../src/locate/safe-path';
import { redactForExport } from '../../src/render/redact';
import { cardText, renderCardHtml, renderCardSvg } from './card';
import { checkLine, drawSample, scoreCheck } from './check';
import { countGoAheads, inWindow, windowStart } from './count';
import { readReplies } from './replies';

declare const __SAID_YES_VERSION__: string | undefined;
export const VERSION = typeof __SAID_YES_VERSION__ === 'string' ? __SAID_YES_VERSION__ : '0.0.0-dev';

export const DAYS = 30;

const HELP = `said-yes: how often did you only tell your AI to go ahead?

  said-yes                 the number for the last ${DAYS} days
  said-yes --card          also save a picture, without asking
  said-yes --json          numbers and dates only
  said-yes check           judge 50 of your own replies and see whether the count is right

  -o, --out <folder>       where the picture goes, if you want one (default: this folder)
  --force                  overwrite an existing picture
  --dir <folder>           another Claude Code "projects" folder
  --help, --version

It reads the Claude Code chats on this computer. Nothing is sent anywhere.
`;

export interface SaidYesIo {
    out(s: string): void;
    err(s: string): void;
    /** Asks a question and gives the answer, null when there is none. Absent when nobody is at the terminal. */
    ask?: (question: string) => Promise<string | null>;
    home?: string;
    env?: NodeJS.ProcessEnv;
    now?: number;
    /** stderr is a terminal: a progress line is drawn there. */
    errIsTTY?: boolean;
}

interface Options { command: 'count' | 'check'; card: boolean; json: boolean; force: boolean; out?: string; dir?: string }

function parse(argv: readonly string[]): Options | string {
    const o: Options = { command: 'count', card: false, json: false, force: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === 'check' && i === 0) { o.command = 'check'; }
        else if (a === '--card') { o.card = true; }
        else if (a === '--json') { o.json = true; }
        else if (a === '--force') { o.force = true; }
        else if (a === '-o' || a === '--out' || a === '--dir') {
            const v = argv[++i];
            if (!v || v.startsWith('-')) { return `${a} needs a folder`; }
            if (a === '--dir') { o.dir = v; } else { o.out = v; }
        } else { return `unknown option: ${a}`; }
    }
    if (o.command === 'check' && (o.card || o.json || o.out)) { return 'check takes no --card, --out or --json'; }
    if (o.json && o.card) { return 'use --json or --card, not both'; }
    return o;
}

export function claudeProjectsDir(home: string, env: NodeJS.ProcessEnv): string {
    return path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
}

/** `dir` with every link resolved, also when its last folders do not exist yet. */
function realDir(dir: string): string {
    const missing: string[] = [];
    for (let d = dir; ; d = path.dirname(d)) {
        try { return path.join(fs.realpathSync(d), ...missing); } catch { missing.unshift(path.basename(d)); }
        if (path.dirname(d) === d) { return dir; }
    }
}

/** One line for the screen: secrets replaced, and no control characters that could change the terminal. */
function oneLine(s: string, max: number, end = false): string {
    const t = redactForExport(s).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
    if (t.length <= max) { return t; }
    return end ? `… ${t.slice(-max)}` : `${t.slice(0, max)} …`;
}

async function runCheck(rows: NonNullable<ReturnType<typeof drawSample>>, io: SaidYesIo, ask: NonNullable<SaidYesIo['ask']>): Promise<0> {
    io.out(`${rows.length} of your own replies. For each one: does it do nothing but tell the AI to go ahead?\n`
        + 'Words such as commit, push or sync may come with it. A question, new work, a choice or a complaint is a no.\n'
        + 'Answer y or n, or q to stop. Only the last line is for sharing, and it holds no text.\n');
    const answers: boolean[] = [];
    for (const [i, r] of rows.entries()) {
        io.out(`\n${i + 1} of ${rows.length}\n  AI:  ${oneLine(r.reply.ai, 350, true)}\n  You: ${oneLine(r.reply.text, 400)}\n`);
        for (;;) {
            const a = await ask('  Only a go-ahead? (y/n/q) ');
            const v = a === null ? 'q' : a.trim().toLowerCase();
            if (v === 'q') { io.out('\nStopped. Nothing was kept.\n'); return 0; }
            if (v === 'y' || v === 'yes') { answers.push(true); break; }
            if (v === 'n' || v === 'no') { answers.push(false); break; }
        }
    }
    io.out(`\nThank you. This is the line to share:\n${checkLine(scoreCheck(rows, answers), VERSION)}\n`);
    return 0;
}

export async function runSaidYes(argv: readonly string[], io: SaidYesIo): Promise<0 | 1 | 2 | 3 | 4> {
    if (argv.includes('--help') || argv.includes('-h')) { io.out(HELP); return 0; }
    if (argv.includes('--version') || argv.includes('-v')) { io.out(`${VERSION}\n`); return 0; }
    const o = parse(argv);
    if (typeof o === 'string') { io.err(`${o}\nSee: said-yes --help\n`); return 1; }
    if (o.command === 'check' && !io.ask) { io.err('check asks questions: run it in a terminal.\n'); return 1; }
    if (o.out && !o.card && !io.ask) { io.err('-o needs --card when nobody can answer a question.\n'); return 1; }

    const now = io.now ?? Date.now();
    const root = path.resolve(o.dir ?? claudeProjectsDir(io.home ?? os.homedir(), io.env ?? process.env));
    const chats = findClaudeSessions(root);
    if (chats.length === 0) { io.err(`No Claude Code chats found in ${root}\nUse --dir to point to another folder.\n`); return 2; }
    const start = windowStart(now, DAYS);
    const files = chats.filter((c) => c.mtimeMs >= start).map((c) => c.file);
    const progress = io.errIsTTY ? (n: number): void => { io.err(`\rReading your chats: ${n} of ${files.length} `); } : undefined;
    const { replies, unreadable } = await readReplies(files, new Set(), progress);
    if (progress && files.length) { io.err(`\r${' '.repeat(60)}\r`); }
    if (unreadable > 0) {
        if (unreadable === files.length) { io.err('None of the chats could be read.\n'); return 3; }
        io.err(`${unreadable} ${unreadable === 1 ? 'chat' : 'chats'} could not be read to the end, so the number may be too low.\n`);
    }

    if (o.command === 'check') {
        const rows = drawSample(inWindow(replies, now, DAYS), 1);
        if (!rows) { io.err(`Not enough replies to check yet: at least 10 go-aheads and 10 other replies in the last ${DAYS} days are needed.\n`); return 2; }
        return runCheck(rows, io, io.ask!);
    }

    const c = countGoAheads(replies, now, DAYS);
    if (o.json) { io.out(`${JSON.stringify(c, null, 2)}\n`); return 0; }
    io.out(cardText(c));
    if (c.goAheads === 0) {
        if (o.card) { io.out('No picture saved: there is no number to show.\n'); }
        return 0;
    }
    if (!o.card) {
        const a = io.ask ? await io.ask('Save a picture of this? (y/N) ') : null;
        if (!/^y(es)?$/i.test((a ?? '').trim())) { return 0; }
    }
    const dir = realDir(path.resolve(o.out ?? '.'));
    const base = `said-yes-${c.to}`;
    const svg = renderCardSvg(c);
    const targets: [string, string][] = [
        [path.join(dir, `${base}.svg`), svg],
        [path.join(dir, `${base}.html`), renderCardHtml(svg, `${base}.png`)],
    ];
    for (const [file] of targets) {
        const problem = exportTargetProblem(file, [root], o.force);
        if (problem) { io.err(`${problem}\n`); return 4; }
    }
    try {
        fs.mkdirSync(dir, { recursive: true });
        for (const [file, body] of targets) { fs.writeFileSync(file, body, 'utf8'); }
    } catch (e) {
        io.err(`The picture could not be saved: ${(e as Error).message}\n`);
        return 3;
    }
    io.out(`Saved:\n${targets.map(([f]) => `  ${f}`).join('\n')}\nOpen the .html file to look at it and save a PNG. Share it only if you want to.\n`);
    return 0;
}

/* istanbul ignore next: process entry */
if (require.main === module) {
    process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') { process.exit(0); } throw e; });
    const atTerminal = process.stdin.isTTY === true && process.stdout.isTTY === true;
    let rl: readline.Interface | undefined;
    let closed = false;
    const ask = (q: string): Promise<string | null> => new Promise((resolve) => {
        if (closed) { resolve(null); return; }
        if (!rl) {
            rl = readline.createInterface({ input: process.stdin, output: process.stdout });
            rl.on('close', () => { closed = true; }); // also between two questions
        }
        const onClose = (): void => { resolve(null); };
        rl.once('close', onClose);
        rl.question(q, (a) => { rl!.off('close', onClose); resolve(a); });
    });
    void runSaidYes(process.argv.slice(2), {
        out: (s) => { process.stdout.write(s); },
        err: (s) => { process.stderr.write(s); },
        ask: atTerminal ? ask : undefined,
        errIsTTY: process.stderr.isTTY === true,
    }).catch((e: Error) => { process.stderr.write(`said-yes stopped: ${e.message}\n`); return 3 as const; })
        .then((code) => { process.exitCode = code; rl?.close(); });
}
