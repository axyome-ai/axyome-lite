/**
 * `axyome-lite where | list | export | stats | usage | report | card | wrapped | statusline`.
 * Exit codes: 0 ok · 1 usage · 2 not found · 3 unreadable / unsupported / too large · 4 refused.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ASSISTANT_LABEL, ASSISTANTS, LiteError, type Assistant, type SessionRef } from './model';
import { discoverAll, storeRoots, whereReportMarkdown, type DiscoverOptions } from './locate';
import { exportTargetProblem } from './locate/safe-path';
import { labelSession, readConversation } from './read';
import { renderConversationMarkdown } from './render/markdown';
import { redactForExport } from './render/redact';
import { collectChatStats } from './stats/collect';
import { sumRecentTokens } from './stats/tokens';
import { claudeRetentionNote, collectWrapped, parseYear, RETENTION_NOTE, wrappedTokens } from './stats/wrapped';
import { renderWrappedHtml } from './render/wrapped-html';
import { renderWrappedSvg } from './render/wrapped-svg';
import { cardFigures, cardTitle, periodCardText, renderPeriodCardHtml, renderPeriodCardSvg } from './render/period-card';
import { renderPeriodReport } from './report/period-report';
import { WEEKDAY_SHORT } from './usage/patterns';
import { aggregateUsage, type Period, type UsageData } from './usage/aggregate';
import { windowLabel } from './usage/codex-limits';
import { chatsAtRisk, readCleanupPeriod } from './usage/retention';
import { scanUsage, usageRefs, type ScanProgress } from './usage/scan';
import { cliProgressBar } from './render/progress-text';
import { formatTokens } from './vscode/dashboard';
import { nodeProcess, statuslineMain, type StatuslineProcess } from './statusline/main';

declare const __LITE_VERSION__: string | undefined;
export const VERSION = typeof __LITE_VERSION__ === 'string' ? __LITE_VERSION__ : '0.0.0-dev';

export interface CliIo {
    out(s: string): void;
    err(s: string): void;
    discover?: DiscoverOptions;
    now?: number;
    writeFile?: (file: string, text: string) => void;
    exists?: (file: string) => boolean;
    /** stderr is a terminal: the scan draws its progress line there (PB-11). Never set for pipes or CI. */
    errIsTTY?: boolean;
    /** The clock for the progress line (tests). */
    clock?: () => number;
    /** `statusline`: stdin, environment and home (tests); this process when absent. */
    statusline?: StatuslineProcess;
}

/** CLI_PROGRESS_EVERY_MS: the line is redrawn at most this often, and once at the end before it is cleared. */
export const CLI_PROGRESS_EVERY_MS = 250;

/** A progress line on stderr, redrawn in place with "\r"; undefined when stderr is not a terminal. */
export function cliProgress(io: CliIo): { onProgress: (p: ScanProgress) => void; end: () => void } | undefined {
    if (!io.errIsTTY) { return undefined; }
    const clock = io.clock ?? Date.now;
    const started = clock();
    let last = -Infinity;
    let width = 0;
    const draw = (line: string): void => { io.err(`\r${line.padEnd(width)}`); width = Math.max(width, line.length); };
    return {
        onProgress: (p) => {
            const t = clock();
            if (p.done < p.total && t - last < CLI_PROGRESS_EVERY_MS) { return; }
            last = t;
            draw(cliProgressBar({ ...p, elapsedMs: t - started }));
        },
        end: () => { if (width > 0) { io.err(`\r${' '.repeat(width)}\r`); } },
    };
}

const HELP = `axyome-lite ${'{version}'}: find, open and export your Copilot, Claude Code and Codex chats.

  axyome-lite where [--json]                      where each assistant keeps its chats
  axyome-lite list [--assistant copilot|claude|codex] [--since YYYY-MM-DD] [--no-redact] [--json]
  axyome-lite export <id|path> [-o file.md] [--stdout] [--no-redact] [--no-footer] [--force]
  axyome-lite stats [--days 30] [--json]          chats per day, largest, storage, tokens (7 days)
  axyome-lite usage [--today|--days 7|30|90|--all] [--assistant copilot|claude|codex] [--heatmap] [--json]
                                                  prompts, requests, tool calls, tokens per model, Copilot credits,
                                                  projects, Codex limits (reads every chat; nothing is stored);
                                                  --heatmap adds prompts by weekday and hour
  axyome-lite report [--today|--days 7|30|90|--all] [--assistant …] [--projects] [-o file.md] [--force]
                                                  the period's tables as Markdown (no chat text, titles or paths)
  axyome-lite card [--today|--days 7|30|90|--all] [-o dir] [--force]
                                                  a picture of the period with counts only (SVG + a page to save a PNG)
  axyome-lite wrapped [--year YYYY] [-o dir] [--json] [--force]
                                                  your AI coding year as a picture (SVG + a page to save a PNG)
  axyome-lite statusline [--print-settings] [--no-color]
                                                  one line for Claude Code's status line: today's prompts and tokens,
                                                  context used, the live Codex limit (reads Claude Code's JSON on stdin;
                                                  today's chats are read again in the background)

Local only: no network, no account, nothing stored. Search every chat, replay any day and give your
assistant a memory: Axyome XM, https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm
`;

function flag(args: string[], name: string): boolean {
    const i = args.indexOf(name);
    if (i >= 0) { args.splice(i, 1); return true; }
    return false;
}

function option(args: string[], ...names: string[]): string | undefined {
    for (const name of names) {
        const i = args.indexOf(name);
        if (i >= 0) {
            const v = args[i + 1];
            args.splice(i, 2);
            return v;
        }
    }
    return undefined;
}

function findRef(sessions: readonly SessionRef[], idOrPath: string): SessionRef | undefined {
    const byId = sessions.find((s) => s.id === idOrPath);
    if (byId) { return byId; }
    let real: string;
    try { real = fs.realpathSync(path.resolve(idOrPath)); } catch { return undefined; }
    return sessions.find((s) => s.file === real || s.file.toLowerCase() === real.toLowerCase());
}

const EXIT: Record<LiteError['code'], number> = { 'not-found': 2, unreadable: 3, 'too-large': 3, refused: 4 };

/** `--today`, `--days 7|30|90` or `--all` (default 30 days); a string is the error text. */
/** The period options. A period and an error are told apart by shape: 'today' and 'all' are periods, not errors. */
export function periodArg(args: string[], cmd: string): { period: Period } | { error: string } {
    const today = flag(args, '--today');
    const all = flag(args, '--all');
    const daysArg = option(args, '--days');
    if ([today, all, daysArg !== undefined].filter(Boolean).length > 1) { return { error: `${cmd}: use one of --today, --days, --all` }; }
    if (today) { return { period: 'today' }; }
    if (all) { return { period: 'all' }; }
    if (daysArg === undefined) { return { period: 30 }; }
    const n = Number(daysArg);
    return n === 7 || n === 30 || n === 90 ? { period: n } : { error: `${cmd}: --days must be 7, 30 or 90` };
}

/** A chat's title without the secrets someone may have typed in the first prompt. */
const redactedTitle = (title: string | undefined): string | undefined => (title ? redactForExport(title) : title);

/** The usage figures for the CLI: one in-process scan, nothing stored (OD-UD2). */
async function cliUsage(io: CliIo, period: Period, which: Assistant | undefined): Promise<{ data: UsageData; d: Awaited<ReturnType<typeof discoverAll>>; now: number }> {
    const now = io.now ?? Date.now();
    const d = await discoverAll(io.discover);
    const bar = cliProgress(io);
    const scan = await scanUsage(usageRefs(d), {}, bar ? { onProgress: bar.onProgress } : {});
    bar?.end();
    const byId = new Map(d.sessions.map((s) => [s.id, s]));
    const data = aggregateUsage(Object.values(scan.files), {
        period, now, assistants: which ? [which] : undefined,
        titleOf: (id) => { const ref = byId.get(id); return ref ? redactedTitle(labelSession(ref).title) : undefined; },
        workspaceFolders: [process.cwd()],
        home: io.discover?.home ?? os.homedir(),
    });
    return { data, d, now };
}

/** The heatmap as text: 7 rows (Monday first) × 24 hours. */
export function heatmapText(grid: readonly (readonly number[])[]): string {
    const w = Math.max(3, ...grid.flat().map((v) => String(v).length + 1));
    const head = `     ${Array.from({ length: 24 }, (_, h) => String(h).padStart(w)).join('')}`;
    const rows = grid.map((r, d) => `${WEEKDAY_SHORT[d].padEnd(5)}${r.map((v) => String(v).padStart(w)).join('')}`);
    return `Prompts by weekday and hour (local time):\n${head}\n${rows.join('\n')}\n`;
}

export async function runCli(argv: readonly string[], io: CliIo): Promise<number> {
    const args = [...argv];
    const cmd = args.shift();
    if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { io.out(HELP.replace('{version}', VERSION)); return cmd ? 0 : 1; }
    if (cmd === '--version' || cmd === '-v') { io.out(`${VERSION}\n`); return 0; }
    // Always exit 0, with one line on stdout: Claude Code blanks the status line on any other code.
    if (cmd === 'statusline') { return statuslineMain('axyome-lite statusline', args, io.statusline ?? { ...nodeProcess(['statusline', '--refresh']), out: io.out, err: io.err }); }
    const json = flag(args, '--json');
    try {
        if (cmd === 'where') {
            const d = await discoverAll(io.discover);
            if (json) { io.out(`${JSON.stringify(d.roots, null, 2)}\n`); return 0; }
            const found = d.roots.filter((r) => r.exists && r.files > 0);
            if (found.length === 0) {
                io.out(`none found. Checked:\n${d.roots.map((r) => `  ${ASSISTANT_LABEL[r.assistant]}: ${r.path}`).join('\n')}\n`);
                return 0;
            }
            for (const r of d.roots) {
                io.out(`${ASSISTANT_LABEL[r.assistant]}${r.editor ? ` (${r.editor})` : ''}: ${r.exists ? `${r.files} chats, ${(r.bytes / 1048576).toFixed(1)} MB` : 'not found'}  ${r.path}\n`);
            }
            return 0;
        }
        if (cmd === 'list') {
            const which = option(args, '--assistant') as Assistant | undefined;
            const since = option(args, '--since');
            const noRedact = flag(args, '--no-redact');
            if (which && !ASSISTANTS.includes(which)) { io.err(`unknown assistant: ${which}\n`); return 1; }
            const sinceMs = since ? new Date(`${since}T00:00:00`).getTime() : undefined;
            const d = await discoverAll(io.discover);
            const rows = d.sessions.filter((s) => (!which || s.assistant === which) && (sinceMs === undefined || s.mtimeMs >= sinceMs));
            // Same title and folder as the Chats view: at most 64 KB read from each listed chat.
            const labelled = rows.map((s) => { const l = labelSession(s); return { s, l: noRedact ? l : { ...l, title: redactedTitle(l.title) } }; });
            if (json) {
                io.out(`${JSON.stringify(labelled.map(({ s, l }) => ({ id: s.id, assistant: s.assistant, project: l.project ?? null, changed: new Date(s.mtimeMs).toISOString(), size: s.size, title: l.title ?? null, file: s.file })), null, 2)}\n`);
                return 0;
            }
            for (const { s, l } of labelled) {
                io.out(`${s.id}\t${new Date(s.mtimeMs).toISOString().slice(0, 16)}\t${l.project ?? '—'}\t${l.title ?? ''}\n`);
            }
            return 0;
        }
        if (cmd === 'export') {
            const outFile = option(args, '-o', '--out');
            const toStdout = flag(args, '--stdout');
            const noRedact = flag(args, '--no-redact');
            const noFooter = flag(args, '--no-footer');
            const force = flag(args, '--force');
            const target = args.shift();
            if (!target) { io.err('export needs an id (from `list`) or a path\n'); return 1; }
            const d = await discoverAll(io.discover);
            const ref = findRef(d.sessions, target);
            if (!ref) { io.err(`not found: ${target}\n`); return 2; }
            const conv = await readConversation(ref);
            const md = renderConversationMarkdown(conv, { redact: !noRedact, footer: !noFooter });
            if (noRedact) { io.err('warning: export is not redacted (secrets in the chat are kept)\n'); }
            if (toStdout || !outFile) { io.out(md); return 0; }
            const dest = path.resolve(outFile);
            const problem = exportTargetProblem(dest, storeRoots(d), force, io.exists ?? fs.existsSync);
            if (problem) { io.err(`${problem}\n`); return 4; }
            (io.writeFile ?? ((f, t) => fs.writeFileSync(f, t, 'utf8')))(dest, md);
            io.out(`${dest}\n`);
            return 0;
        }
        if (cmd === 'stats') {
            const days = Number(option(args, '--days') ?? '30');
            const d = await discoverAll(io.discover);
            const stats = collectChatStats(d.sessions, { days: Number.isFinite(days) ? days : 30, now: io.now });
            const tokens = await sumRecentTokens(d.sessions, { now: io.now, claudeSubagentFiles: d.claudeSubagents });
            if (json) {
                const byId = new Map(d.sessions.map((s) => [s.id, s]));
                const largest = stats.largest.map((r) => {
                    const ref = byId.get(r.id);
                    const title = redactedTitle(r.title ?? (ref ? labelSession(ref).title : undefined));
                    return title ? { ...r, title } : r;
                });
                io.out(`${JSON.stringify({ ...stats, largest, tokens: { hours: tokens.hours, claude: tokens.claude, codex: tokens.codex, copilot: tokens.copilot } }, null, 2)}\n`);
                return 0;
            }
            io.out(`Chats: ${ASSISTANTS.map((a) => `${ASSISTANT_LABEL[a]} ${stats.perAssistant[a]}`).join(' · ')}\n`);
            io.out(`Storage: ${ASSISTANTS.map((a) => `${ASSISTANT_LABEL[a]} ${(stats.storage[a] / 1048576).toFixed(1)} MB`).join(' · ')}\n`);
            io.out(`Chats changed per day, last ${stats.days} days:\n`);
            for (const day of stats.perDay) { if (day.count > 0) { io.out(`  ${day.date}  ${day.count}\n`); } }
            if (stats.largest.length) {
                io.out('Largest chats:\n');
                const byId = new Map(d.sessions.map((s) => [s.id, s]));
                for (const r of stats.largest) {
                    const ref = byId.get(r.id);
                    io.out(`  ${(r.size / 1048576).toFixed(1)} MB  ${r.id}  ${redactedTitle(r.title ?? (ref ? labelSession(ref).title : undefined)) ?? ''}\n`);
                }
            }
            io.out(`Tokens, last 7 days: Claude Code ${tokens.claude ? tokens.claude.total : 'n/a'} · Codex ${tokens.codex ? tokens.codex.total : 'n/a'} (Copilot tokens and credits: axyome-lite usage)\n`);
            return 0;
        }
        if (cmd === 'usage' || cmd === 'report' || cmd === 'card') {
            const which = cmd === 'card' ? undefined : option(args, '--assistant') as Assistant | undefined;
            const heatmap = cmd === 'usage' && flag(args, '--heatmap');
            const projects = cmd === 'report' && flag(args, '--projects');
            const outArg = cmd === 'usage' ? undefined : option(args, '-o', '--out');
            const force = cmd !== 'usage' && flag(args, '--force');
            const parsed = periodArg(args, cmd);
            if ('error' in parsed) { io.err(`${parsed.error}\n`); return 1; }
            const period = parsed.period;
            if (args.length > 0) { io.err(`${cmd}: unknown argument ${args[0]}\n`); return 1; }
            if (which && !ASSISTANTS.includes(which)) { io.err(`unknown assistant: ${which}\n`); return 1; }
            const { data, d, now } = await cliUsage(io, period, which);
            const write = io.writeFile ?? ((f: string, t: string) => fs.writeFileSync(f, t, 'utf8'));
            if (cmd === 'report') {
                const md = renderPeriodReport(data, { includeProjects: projects, generatedAt: new Date(now).toISOString() });
                if (!outArg) { io.out(md); return 0; }
                const dest = path.resolve(outArg);
                const problem = exportTargetProblem(dest, storeRoots(d), force, io.exists ?? fs.existsSync);
                if (problem) { io.err(`${problem}\n`); return 4; }
                write(dest, md);
                io.out(`${dest}\n`);
                return 0;
            }
            if (cmd === 'card') {
                const f = cardFigures(data);
                if (json) { io.out(`${JSON.stringify(f, null, 2)}\n`); return 0; }
                const dir = path.resolve(outArg ?? '.');
                const base = `axyome-lite-${String(period)}`;
                const svg = renderPeriodCardSvg(f);
                const files: [string, string][] = [
                    [path.join(dir, `${base}.svg`), svg],
                    [path.join(dir, `${base}.html`), renderPeriodCardHtml(svg, cardTitle(f), `${base}.png`)],
                ];
                for (const [file] of files) {
                    const problem = exportTargetProblem(file, storeRoots(d), force, io.exists ?? fs.existsSync);
                    if (problem) { io.err(`${problem}\n`); return 4; }
                }
                if (!io.writeFile) { fs.mkdirSync(dir, { recursive: true }); }
                for (const [file, text] of files) { write(file, text); }
                io.out(`${files.map(([x]) => x).join('\n')}\n${periodCardText(f)}\n`);
                return 0;
            }
            const cleanup = readCleanupPeriod(io.discover?.home ?? os.homedir());
            const risk = chatsAtRisk(d.sessions, cleanup.days, now);
            const retention = data.assistants.includes('claude') ? { days: cleanup.days, fromSetting: cleanup.fromSetting, soon: risk.soon.length, past: risk.past.length } : undefined;
            if (json) { io.out(`${JSON.stringify({ ...data, ...(retention ? { retention } : {}) }, null, 2)}\n`); return 0; }
            io.out(usageText(data, retention, now));
            if (heatmap) { io.out(`\n${heatmapText(data.heatmap)}`); }
            return 0;
        }
        if (cmd === 'wrapped') {
            const now = io.now ?? Date.now();
            const yearArg = option(args, '--year');
            const outDir = option(args, '-o', '--out');
            const force = flag(args, '--force');
            if (args.length > 0) { io.err(`wrapped: unknown argument ${args[0]}\n`); return 1; }
            let year: number;
            try { year = parseYear(yearArg, now); } catch (e) { io.err(`${(e as Error).message}\n`); return 1; }
            const d = await discoverAll(io.discover);
            const stats = collectWrapped(d.sessions, { year });
            if (stats.total === 0) { io.err(`No chats found for ${year} on this machine.\n`); return 2; }
            const tokens = await wrappedTokens(d.sessions, { year, now, claudeSubagentFiles: d.claudeSubagents });
            const note = claudeRetentionNote(d.sessions, now) ? RETENTION_NOTE : null;
            if (json) {
                io.out(`${JSON.stringify({ ...stats, tokens: { claude: tokens.claude, codex: tokens.codex, copilot: tokens.copilot }, note }, null, 2)}\n`);
                return 0;
            }
            const dir = path.resolve(outDir ?? '.');
            const svg = renderWrappedSvg(stats, tokens);
            const files: [string, string][] = [
                [path.join(dir, `axyome-wrapped-${year}.svg`), svg],
                [path.join(dir, `axyome-wrapped-${year}.html`), renderWrappedHtml(svg, year)],
            ];
            // Check both targets before writing either, so a refusal never leaves half a result.
            for (const [file] of files) {
                const problem = exportTargetProblem(file, storeRoots(d), force, io.exists ?? fs.existsSync);
                if (problem) { io.err(`${problem}\n`); return 4; }
            }
            if (!io.writeFile) { fs.mkdirSync(dir, { recursive: true }); }
            for (const [file, text] of files) { (io.writeFile ?? ((f, t) => fs.writeFileSync(f, t, 'utf8')))(file, text); }
            io.out(`${files.map(([f]) => f).join('\n')}\n`);
            if (note) { io.out(`Note: ${note}\n`); }
            return 0;
        }
        io.err(`unknown command: ${cmd}\n`);
        io.out(HELP.replace('{version}', VERSION));
        return 1;
    } catch (e) {
        if (e instanceof LiteError) { io.err(`${e.message}\n`); return EXIT[e.code]; }
        io.err(`${(e as Error).message}\n`);
        return 3;
    }
}

const num = (x: number): string => Math.round(x).toLocaleString('en-US');

/** The `usage` report as plain text (the same figures as the Usage tab). */
export function usageText(u: UsageData, retention: { days: number; fromSetting: boolean; soon: number; past: number } | undefined, now: number): string {
    const out: string[] = [];
    out.push(`${u.label} · ${u.assistants.map((a) => ASSISTANT_LABEL[a]).join(', ')}`);
    out.push(`Prompts ${num(u.tiles.prompts)} · Requests ${num(u.tiles.requests)} · Tool calls ${num(u.tiles.toolCalls)} · Active days ${num(u.tiles.activeDays)} · Tokens ${formatTokens(u.tiles.tokens)}`
        + (u.tiles.credits === null ? '' : ` · Copilot credits ${u.tiles.credits.toFixed(1)} (1 credit = $0.01, GitHub)`));
    out.push('', 'Tokens by assistant (input / output / cache read / cache write):');
    for (const a of ASSISTANTS) {
        const t = u.byAssistant[a];
        if (t) { out.push(`  ${ASSISTANT_LABEL[a].padEnd(12)} ${formatTokens(t.input)} / ${formatTokens(t.output)} / ${formatTokens(t.cacheRead)} / ${formatTokens(t.cacheWrite)}  total ${formatTokens(t.total)}`); }
    }
    if (u.models.length) {
        out.push('', 'Models:');
        for (const m of u.models.slice(0, 15)) {
            out.push(`  ${ASSISTANT_LABEL[m.assistant].padEnd(12)} ${m.model.padEnd(28)} ${num(m.requests).padStart(7)} requests  ${formatTokens(m.total).padStart(8)} tokens${m.cacheHit === null ? '' : `  cache hit ${Math.round(m.cacheHit * 100)} %`}${m.credits === null ? '' : `  ${m.credits.toFixed(1)} credits`}`);
        }
    }
    if (u.projects.length) {
        out.push('', 'Projects:');
        for (const p of u.projects.slice(0, 10)) { out.push(`  ${p.project.padEnd(28)} ${num(p.chats).padStart(4)} ${p.chats === 1 ? 'chat ' : 'chats'}  ${num(p.prompts).padStart(6)} prompts  ${formatTokens(p.tokens).padStart(8)} tokens`); }
    }
    if (u.codexLimits) {
        out.push('', `Codex limits (as of the last Codex turn, ${u.codexLimits.at}):`);
        for (const w of u.codexLimits.windows) {
            out.push(Date.parse(w.resetsAt) <= now ? `  ${windowLabel(w.minutes)} window: reset since ${w.resetsAt}` : `  used ${Math.round(w.usedPercent)} % of the ${windowLabel(w.minutes)} window, resets ${w.resetsAt}`);
        }
    }
    if (retention && retention.soon + retention.past > 0) {
        out.push('', `Claude Code deletes chats not used for ${retention.days} days: ${retention.soon} reach that age in the next 7 days${retention.past ? `, ${retention.past} are past it` : ''}. Export them with \`axyome-lite export\`.`);
    }
    if (u.coverage.length) { out.push('', ...u.coverage); }
    return `${out.join('\n')}\n`;
}

/**
 * End quietly when the reader of our output goes away (`axyome-lite list | head`): EPIPE exits 0, like other
 * command-line tools. Any other stream error is rethrown.
 */
export function guardPipe(stream: Pick<NodeJS.EventEmitter, 'on'>, exit: (code: number) => void): void {
    stream.on('error', (e: NodeJS.ErrnoException) => {
        if (e && e.code === 'EPIPE') { exit(0); return; }
        throw e;
    });
}

/* istanbul ignore next: process entry */
if (require.main === module) {
    guardPipe(process.stdout, (code) => process.exit(code));
    void runCli(process.argv.slice(2), {
        out: (s) => process.stdout.write(s),
        err: (s) => process.stderr.write(s),
        errIsTTY: process.stderr.isTTY === true,
        discover: { home: os.homedir(), extraVsCodeUserDirs: (process.env.AXYOME_LITE_EXTRA_DIRS ?? '').split(path.delimiter).filter(Boolean) },
    }).then((code) => { process.exitCode = code; });
}
