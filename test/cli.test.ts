/** C-1…C-13: the CLI on a temporary home (platform linux). */
import { spawn } from 'child_process';
import { build as esbuild } from 'esbuild';
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'events';
import { guardPipe, runCli, type CliIo } from '../src/cli';
import { discoverAll } from '../src/locate';
import { labelSession } from '../src/read';
import { readClaudeConversation } from '../src/read/claude';
import { renderConversationMarkdown } from '../src/render/markdown';
import { aggregateUsage, type UsageData } from '../src/usage/aggregate';
import { scanUsage, usageRefs } from '../src/usage/scan';
import { EXPECTED, NOW_MS, makeTmpHome, tmpDir, type TmpHome } from './helpers';

function io(h: TmpHome | { home: string }, extra: Partial<CliIo> = {}): CliIo & { stdout: string; stderr: string } {
    const o = {
        stdout: '', stderr: '',
        out(s: string) { o.stdout += s; },
        err(s: string) { o.stderr += s; },
        discover: { platform: 'linux', env: {}, home: h.home },
        now: NOW_MS,
        ...extra,
    };
    return o;
}

describe('runCli', () => {
    it('C-1 where lists the three assistants', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['where'], o)).toBe(0);
        expect(o.stdout).toMatch(/^Copilot \(Code\): 3 chats/m);
        expect(o.stdout).toMatch(/^Claude Code: 2 chats/m);
        expect(o.stdout).toMatch(/^Codex: 1 chats/m);
    });

    it('C-2 where with nothing found prints the checked paths, exit 0', async () => {
        const o = io({ home: tmpDir() });
        expect(await runCli(['where'], o)).toBe(0);
        expect(o.stdout).toContain('none found. Checked:');
        expect(o.stdout).toContain('.claude');
    });

    it('C-3 list --json gives ids prefixed by assistant', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['list', '--json'], o)).toBe(0);
        const rows = JSON.parse(o.stdout) as { id: string }[];
        expect(rows).toHaveLength(6);
        expect(new Set(rows.map((r) => r.id.split(':')[0]))).toEqual(new Set(['copilot', 'claude', 'codex']));
    });

    it('C-4 export to a file writes the rendered Markdown', async () => {
        const h = makeTmpHome();
        const dest = path.join(tmpDir(), 'chat.md');
        const o = io(h);
        expect(await runCli(['export', `claude:${EXPECTED.sessionIds.claude}`, '-o', dest], o)).toBe(0);
        const expected = renderConversationMarkdown(await readClaudeConversation({ id: `claude:${EXPECTED.sessionIds.claude}`, file: fs.realpathSync(h.files.claude1) }), { redact: true, footer: true });
        expect(fs.readFileSync(dest, 'utf8')).toBe(expected);
        expect(o.stdout.trim()).toBe(path.resolve(dest));
    });

    it('C-5 refuses to overwrite without --force', async () => {
        const h = makeTmpHome();
        const dest = path.join(tmpDir(), 'chat.md');
        fs.writeFileSync(dest, 'keep me');
        const o = io(h);
        expect(await runCli(['export', `claude:${EXPECTED.sessionIds.claude}`, '-o', dest], o)).toBe(4);
        expect(fs.readFileSync(dest, 'utf8')).toBe('keep me');
        expect(o.stderr).toContain('already exists');
    });

    it('C-6 refuses to write inside an assistant store', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['export', `claude:${EXPECTED.sessionIds.claude}`, '-o', path.join(h.claudeRoot, 'x.md')], o)).toBe(4);
        expect(fs.existsSync(path.join(h.claudeRoot, 'x.md'))).toBe(false);
        expect(o.stderr).toContain("assistant's chat store");
    });

    it('C-7 unknown id exits 2', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['export', 'claude:nope'], o)).toBe(2);
        expect(o.stderr).toContain('not found');
    });

    it('C-8 --no-redact warns on stderr', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['export', `codex:${EXPECTED.sessionIds.codex}`, '--no-redact'], o)).toBe(0);
        expect(o.stderr).toContain('not redacted');
        expect(o.stdout).toContain('# Parser tests');
    });

    it('C-9 stats --json has the dashboard fields; Copilot tokens are null', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['stats', '--json'], o)).toBe(0);
        const s = JSON.parse(o.stdout) as { perAssistant: Record<string, number>; perDay: unknown[]; largest: unknown[]; storage: Record<string, number>; tokens: { claude: { total: number } | null; codex: { total: number } | null; copilot: unknown } };
        expect(s.perAssistant).toEqual({ copilot: 3, claude: 2, codex: 1 });
        expect(s.perDay).toHaveLength(30);
        expect(s.largest.length).toBeGreaterThan(0);
        expect(s.storage.claude).toBeGreaterThan(0);
        expect(s.tokens.copilot).toBeNull();
        expect(s.tokens.claude).not.toBeNull();
        expect(s.tokens.codex).not.toBeNull();
    });

    it('C-10 (#352) list shows the Chats view titles and the Claude Code folder name, in text and JSON', async () => {
        const h = makeTmpHome();
        const t = io(h);
        expect(await runCli(['list'], t)).toBe(0);
        const lines = t.stdout.trim().split('\n').map((l) => l.split('\t'));
        const claude = lines.find((c) => c[0] === `claude:${EXPECTED.sessionIds.claude}`)!;
        expect(claude[2]).toBe('demo-repo');
        expect(claude[3]).toBe('Build script walkthrough');
        expect(lines.some((c) => c[0].startsWith('copilot:') && c[3] === 'How do I read a file in Node?')).toBe(true);
        expect(lines.some((c) => /^-home-/.test(c[2]))).toBe(false);

        const j = io(h);
        expect(await runCli(['list', '--json'], j)).toBe(0);
        const rows = JSON.parse(j.stdout) as { id: string; project: string | null; title: string | null }[];
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        for (const r of rows) {
            const l = labelSession(d.sessions.find((s) => s.id === r.id)!);
            expect(r.title).toBe(l.title ?? null);
            expect(r.project).toBe(l.project ?? null);
        }
        expect(rows.find((r) => r.id === `claude:${EXPECTED.sessionIds.claude}`)?.title).toBe('Build script walkthrough');
        expect(rows.filter((r) => r.title !== null).length).toBeGreaterThanOrEqual(4);
    });

    it('C-11 (#352) stats --json names the largest chats by title', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['stats', '--json'], o)).toBe(0);
        const s = JSON.parse(o.stdout) as { largest: { id: string; title?: string }[] };
        expect(s.largest.find((r) => r.id === `claude:${EXPECTED.sessionIds.claude}`)?.title).toBe('Build script walkthrough');
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        for (const r of s.largest) { expect(r.title).toBe(labelSession(d.sessions.find((x) => x.id === r.id)!).title); }
    });

    it('C-12 (#353) guardPipe exits 0 on EPIPE and rethrows any other stream error', () => {
        const codes: number[] = [];
        const pipe = new EventEmitter();
        guardPipe(pipe, (c) => codes.push(c));
        pipe.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
        expect(codes).toEqual([0]);
        const other = new EventEmitter();
        guardPipe(other, (c) => codes.push(c));
        expect(() => other.emit('error', Object.assign(new Error('denied'), { code: 'EACCES' }))).toThrow('denied');
        expect(codes).toEqual([0]);
    });

    it('C-13 (#353) the built command ends quietly with exit 0 when its output pipe closes', async () => {
        // Bundle the CLI into a temporary folder (not dist/, which another test rebuilds in parallel).
        const out = path.join(tmpDir('lite-cli-'), 'cli.js');
        await esbuild({ entryPoints: [path.join(__dirname, '..', 'src', 'cli.ts')], outfile: out, bundle: true, platform: 'node', format: 'cjs', target: 'node18', logLevel: 'silent', define: { __LITE_VERSION__: '"0.0.0-test"' } });
        const h = makeTmpHome();
        const env: NodeJS.ProcessEnv = { ...process.env, HOME: h.home, USERPROFILE: h.home };
        delete env.CODEX_HOME;
        const child = spawn(process.execPath, [out, 'list'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.destroy();
        let stderr = '';
        child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
        const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
        expect(stderr).not.toMatch(/EPIPE/);
        expect(code).toBe(0);
    }, 30000);
});

/** CL-U1…CL-U3: `axyome-lite usage` and the stats text. */
describe('runCli usage', () => {
    it('CL-U1 usage --json equals aggregateUsage over the same scan (30 days), plus the retention block', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['usage', '--json'], o)).toBe(0);
        const j = JSON.parse(o.stdout) as UsageData & { retention?: { days: number; fromSetting: boolean } };
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const scan = await scanUsage(usageRefs(d), {});
        const byId = new Map(d.sessions.map((s) => [s.id, s]));
        const want = aggregateUsage(Object.values(scan.files), { period: 30, now: NOW_MS, titleOf: (id) => { const r = byId.get(id); return r ? labelSession(r).title : undefined; } });
        const { retention, ...rest } = j;
        expect(rest).toEqual(JSON.parse(JSON.stringify(want)));
        expect(j.period).toBe(30);
        expect(retention).toMatchObject({ days: 30, fromSetting: false });
        const o2 = io(h);
        expect(await runCli(['usage', '--json', '--assistant', 'codex'], o2)).toBe(0);
        const k = JSON.parse(o2.stdout) as UsageData & { retention?: unknown };
        expect(k.assistants).toEqual(['codex']);
        expect(k.retention).toBeUndefined();
    });

    it('CL-U2 stats text: chats per day, the largest chats, and no "not recorded" line for Copilot', async () => {
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['stats'], o)).toBe(0);
        expect(o.stdout).toContain('Chats changed per day, last 30 days:');
        expect(o.stdout).toContain('Largest chats:');
        expect(o.stdout).toContain('Build script walkthrough');
        expect(o.stdout).toContain('Copilot tokens and credits: axyome-lite usage');
        expect(o.stdout).not.toMatch(/not recorded/i);
    });

    it('CL-U3 usage argument errors exit 1; the text report names the period and the tiles', async () => {
        const h = makeTmpHome();
        for (const args of [['usage', '--days', '12'], ['usage', '--today', '--all'], ['usage', '--assistant', 'gemini'], ['usage', '--colour']]) {
            const o = io(h);
            expect(await runCli(args, o), args.join(' ')).toBe(1);
            expect(o.stderr.length).toBeGreaterThan(0);
        }
        const o = io(h);
        expect(await runCli(['usage', '--days', '7'], o)).toBe(0);
        expect(o.stdout).toMatch(/^Last 7 days/);
        expect(o.stdout).toMatch(/Prompts \d+ · Requests \d+ · Tool calls \d+ · Active days \d+ · Tokens /);
    });
});

/** C-W1…C-W6: `axyome-lite wrapped` on a temporary home whose chats are dated inside the year of "now". */
describe('runCli wrapped', () => {
    const dated = (): TmpHome => {
        const h = makeTmpHome();
        const at = new Date(NOW_MS - 3600_000);
        for (const f of Object.values(h.files)) { fs.utimesSync(f, at, at); }
        return h;
    };
    const year = new Date(NOW_MS).getFullYear();

    it('C-W1 wrapped -o <dir> writes the SVG and the HTML page and prints both paths', async () => {
        const h = dated();
        const dir = tmpDir();
        const o = io(h);
        expect(await runCli(['wrapped', '-o', dir], o)).toBe(0);
        const svg = path.join(dir, `axyome-wrapped-${year}.svg`);
        const html = path.join(dir, `axyome-wrapped-${year}.html`);
        expect(fs.readFileSync(svg, 'utf8')).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1200" height="630"/);
        expect(fs.readFileSync(html, 'utf8')).toContain('Save PNG');
        expect(o.stdout).toContain(svg);
        expect(o.stdout).toContain(html);
        expect(fs.readFileSync(svg, 'utf8')).toContain('6 chats');
    });

    it('C-W2 a second run without --force is refused (exit 4) and changes nothing; --force replaces', async () => {
        const h = dated();
        const dir = tmpDir();
        expect(await runCli(['wrapped', '-o', dir], io(h))).toBe(0);
        const svg = path.join(dir, `axyome-wrapped-${year}.svg`);
        fs.writeFileSync(svg, 'mine');
        const before = fs.statSync(svg).mtimeMs;
        const o = io(h);
        expect(await runCli(['wrapped', '-o', dir], o)).toBe(4);
        expect(o.stderr).toMatch(/already exists/);
        expect(fs.readFileSync(svg, 'utf8')).toBe('mine');
        expect(fs.statSync(svg).mtimeMs).toBe(before);
        expect(await runCli(['wrapped', '-o', dir, '--force'], io(h))).toBe(0);
        expect(fs.readFileSync(svg, 'utf8')).toMatch(/^<svg/);
    });

    it('C-W3 wrapped --json prints the figures and writes nothing', async () => {
        const h = dated();
        const dir = tmpDir();
        const o = io(h);
        const cwd = process.cwd();
        process.chdir(dir);
        try { expect(await runCli(['wrapped', '--json'], o)).toBe(0); } finally { process.chdir(cwd); }
        const j = JSON.parse(o.stdout) as { total: number; year: number; perAssistant: Record<string, number>; tokens: { copilot: unknown } };
        expect(j.total).toBe(6);
        expect(j.year).toBe(year);
        expect(j.perAssistant).toEqual({ copilot: 3, claude: 2, codex: 1 });
        expect(j.tokens.copilot).toBeNull();
        expect(fs.readdirSync(dir)).toEqual([]);
    });

    it('C-W4 wrapped --year abc is a usage error (exit 1) naming --year; an unknown argument too; an empty year is exit 2', async () => {
        const h = dated();
        const o = io(h);
        expect(await runCli(['wrapped', '--year', 'abc'], o)).toBe(1);
        expect(o.stderr).toContain('--year');
        const o2 = io(h);
        expect(await runCli(['wrapped', '--colour'], o2)).toBe(1);
        expect(o2.stderr).toContain('--colour');
        const o3 = io(h);
        expect(await runCli(['wrapped', '--year', '2020', '--json'], o3)).toBe(2);
        expect(o3.stderr).toContain('No chats found for 2020');
    });

    it('C-W5 --help lists the wrapped command', async () => {
        const o = io({ home: tmpDir() });
        expect(await runCli(['--help'], o)).toBe(0);
        expect(o.stdout).toContain('axyome-lite wrapped');
    });

    it('C-W6 when every Claude Code chat is recent, the output explains the 30-day cleanup', async () => {
        const h = dated();
        const o = io(h);
        expect(await runCli(['wrapped', '-o', tmpDir()], o)).toBe(0);
        expect(o.stdout).toContain('cleanupPeriodDays');
        // With an old Claude chat, there is no note.
        const old = new Date(NOW_MS - 90 * 86_400_000);
        fs.utimesSync(h.files.claude2, old, old);
        const o2 = io(h);
        expect(await runCli(['wrapped', '--json'], o2)).toBe(0);
        expect((JSON.parse(o2.stdout) as { note: string | null }).note).toBeNull();
    });
});

/** CL-L1…CL-L3: `report`, `card` and `usage --heatmap` (LD-8, LD-9, LD-3). */
describe('runCli report, card, heatmap', () => {
    const want = async (h: TmpHome, period: Parameters<typeof aggregateUsage>[1]['period']): Promise<UsageData> => {
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const scan = await scanUsage(usageRefs(d), {});
        const byId = new Map(d.sessions.map((s) => [s.id, s]));
        return aggregateUsage(Object.values(scan.files), {
            period, now: NOW_MS, titleOf: (id) => { const r = byId.get(id); return r ? labelSession(r).title : undefined; },
            workspaceFolders: [process.cwd()], home: h.home,
        });
    };

    it('CL-L1 report --days 7 -o f: exactly one write, equal to renderPeriodReport', async () => {
        const { renderPeriodReport } = await import('../src/report/period-report');
        const h = makeTmpHome();
        const writes: [string, string][] = [];
        const dest = path.join(tmpDir(), 'usage.md');
        const o = io(h, { writeFile: (f, t) => { writes.push([f, t]); } });
        expect(await runCli(['report', '--days', '7', '-o', dest], o)).toBe(0);
        expect(writes.map(([f]) => f)).toEqual([path.resolve(dest)]);
        expect(writes[0][1]).toBe(renderPeriodReport(await want(h, 7), { includeProjects: false, generatedAt: new Date(NOW_MS).toISOString() }));
        expect(o.stdout).toBe(`${path.resolve(dest)}\n`);
        const withProjects = io(h);
        expect(await runCli(['report', '--projects'], withProjects)).toBe(0);
        expect(withProjects.stdout).toContain('## Projects');
        const bad = io(h);
        expect(await runCli(['report', '--days', '12'], bad)).toBe(1);
    });

    it('CL-L2 card --days 30 -o dir: exactly the SVG and the HTML page written', async () => {
        const { cardFigures, renderPeriodCardSvg } = await import('../src/render/period-card');
        const h = makeTmpHome();
        const dir = tmpDir();
        const writes: [string, string][] = [];
        const o = io(h, { writeFile: (f, t) => { writes.push([f, t]); } });
        expect(await runCli(['card', '--days', '30', '-o', dir], o)).toBe(0);
        expect(writes.map(([f]) => f)).toEqual([path.join(path.resolve(dir), 'axyome-lite-30.svg'), path.join(path.resolve(dir), 'axyome-lite-30.html')]);
        expect(writes[0][1]).toBe(renderPeriodCardSvg(cardFigures(await want(h, 30))));
        expect(writes[1][1]).toContain(writes[0][1]);
        expect(writes[1][1]).toContain('axyome-lite-30.png');
        expect(o.stdout).toContain('My AI coding month');
        const json = io(h, { writeFile: () => { throw new Error('no write expected'); } });
        expect(await runCli(['card', '--json'], json)).toBe(0);
        expect(JSON.parse(json.stdout)).toEqual(cardFigures(await want(h, 30)));
    });

    it('CL-L3 usage --heatmap: a 7 × 24 text grid whose sum equals the prompts', async () => {
        const { heatmapText } = await import('../src/cli');
        const h = makeTmpHome();
        const o = io(h);
        expect(await runCli(['usage', '--heatmap'], o)).toBe(0);
        const u = await want(h, 30);
        expect(u.tiles.prompts).toBeGreaterThan(0);
        expect(o.stdout.endsWith(heatmapText(u.heatmap))).toBe(true);
        const lines = o.stdout.slice(o.stdout.indexOf('Prompts by weekday and hour')).trim().split('\n').slice(2);
        expect(lines.map((l) => l.slice(0, 3))).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
        const cells = lines.map((l) => l.slice(5).trim().split(/\s+/).map(Number));
        expect(cells.every((r) => r.length === 24)).toBe(true);
        expect(cells.flat().reduce((a, b) => a + b, 0)).toBe(u.tiles.prompts);
    });

    // Found by the criterion 4 run on the Phase 0 copy: `usage --all` exited 1 printing "all" (a period read as an error).
    it('CL-L4 --today and --all are periods for usage, report and card; only bad input is an error', async () => {
        const { periodArg } = await import('../src/cli');
        expect(periodArg(['--today'], 'usage')).toEqual({ period: 'today' });
        expect(periodArg(['--all'], 'usage')).toEqual({ period: 'all' });
        expect(periodArg([], 'usage')).toEqual({ period: 30 });
        expect(periodArg(['--days', '90'], 'report')).toEqual({ period: 90 });
        expect(periodArg(['--days', '12'], 'card')).toEqual({ error: 'card: --days must be 7, 30 or 90' });
        expect(periodArg(['--today', '--all'], 'usage')).toEqual({ error: 'usage: use one of --today, --days, --all' });
        const h = makeTmpHome();
        for (const [args, period] of [[['usage', '--today', '--json'], 'today'], [['usage', '--all', '--json'], 'all']] as const) {
            const o = io(h);
            expect(await runCli([...args], o), args.join(' ')).toBe(0);
            const u = JSON.parse(o.stdout) as UsageData;
            expect(u.period).toBe(period);
            expect(u.tiles).toEqual((await want(h, period)).tiles);
        }
        const all = io(h);
        expect(await runCli(['usage', '--all', '--json'], all)).toBe(0);
        expect((JSON.parse(all.stdout) as UsageData).tiles.prompts).toBeGreaterThan(0);
        const report = io(h);
        expect(await runCli(['report', '--all'], report)).toBe(0);
        expect(report.stdout).toContain('## Summary');
        const card = io(h, { writeFile: () => { throw new Error('no write expected'); } });
        expect(await runCli(['card', '--today', '--json'], card)).toBe(0);
        expect(JSON.parse(card.stdout).period).toBe('today');
    });
});

describe('the command line progress line (PB-11)', () => {
    it('PB-T11 usage on a terminal draws a bar on stderr and clears it; piped, stderr is empty; stdout is the same', async () => {
        const h = makeTmpHome();
        let t = 0;
        const tty = io(h, { errIsTTY: true, clock: () => (t += 300) });
        expect(await runCli(['usage', '--days', '7'], tty)).toBe(0);
        expect(tty.stderr).toMatch(/^\r\[[#-]{20}\] \d+\/\d+ chats/);
        expect(tty.stderr).toMatch(/\r\[#{20}\] (\d+)\/\1 chats/);
        expect(tty.stderr.endsWith('\r')).toBe(true);
        expect(/\r +\r$/.test(tty.stderr)).toBe(true);
        const piped = io(h);
        expect(await runCli(['usage', '--days', '7'], piped)).toBe(0);
        expect(piped.stderr).toBe('');
        expect(tty.stdout).toBe(piped.stdout);
        const json = io(h, { errIsTTY: true, clock: () => (t += 300) });
        expect(await runCli(['usage', '--days', '7', '--json'], json)).toBe(0);
        expect(() => JSON.parse(json.stdout)).not.toThrow();
    });
});
