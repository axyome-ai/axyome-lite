/** SLB-1…SLB-10, RF-8: the status line as a command (`axyome-lite statusline`, the `axyome-statusline` package). */
import * as fs from 'fs';
import * as path from 'path';
import { PassThrough } from 'stream';
import { describe, expect, it } from 'vitest';
import { COMMAND, runStatuslineCli } from '../axyome-statusline/src/cli';
import { runCli } from '../src/cli';
import { discoverAll } from '../src/locate';
import { nodeProcess, readAll, settingsSnippet, statuslineMain, type StatuslineProcess } from '../src/statusline/main';
import { startDetached, type SpawnFn } from '../src/statusline/refresh';
import { refreshCache } from '../src/statusline/run';
import { CACHE_FILE, loadUsageCache } from '../src/usage/cache';
import { NOW_MS, makeTmpHome, setMtime, tmpDir, type TmpHome } from './helpers';

const ROOT = path.join(__dirname, '..');

function todayHome(): TmpHome {
    const h = makeTmpHome();
    for (const f of Object.values(h.files)) { setMtime(f, NOW_MS - 3600_000); }
    return h;
}

type Proc = StatuslineProcess & { stdout: string; stderr: string; cacheHome: string; refreshes: number };

/** A linux process whose cache folder is $XDG_CACHE_HOME/axyome-lite in a temp folder (shared when `cacheHome` is given). */
function proc(h: TmpHome, over: Partial<StatuslineProcess> & { stdinText?: string; cacheHome?: string } = {}): Proc {
    const cacheHome = over.cacheHome ?? tmpDir();
    const p: Proc = {
        stdout: '', stderr: '', cacheHome, refreshes: 0,
        out(s: string) { p.stdout += s; },
        err(s: string) { p.stderr += s; },
        readStdin: async () => over.stdinText ?? '',
        env: { XDG_CACHE_HOME: cacheHome } as Record<string, string | undefined>,
        platform: 'linux',
        home: h.home,
        outIsTTY: false,
        now: () => NOW_MS,
        offsetMin: 0,
        startRefresh: () => { p.refreshes += 1; },
        ...over,
    };
    return p;
}

/** A home and a cache folder already refreshed "now". */
async function refreshed(): Promise<{ h: TmpHome; cacheHome: string }> {
    const h = todayHome();
    const p = proc(h);
    await statuslineMain('axyome-statusline', ['--refresh'], p);
    return { h, cacheHome: p.cacheHome };
}

const CTX = JSON.stringify({ session_id: 's1', context_window: { used_percentage: 85 } });

describe('statuslineMain', () => {
    it('SLB-1 --print-settings prints the settings snippet for the command, and the install line for the package', async () => {
        const h = todayHome();
        const pkg = proc(h);
        expect(await statuslineMain('axyome-statusline', ['--print-settings'], pkg)).toBe(0);
        const snippet = settingsSnippet('axyome-statusline');
        expect(JSON.parse(snippet)).toEqual({ statusLine: { type: 'command', command: 'axyome-statusline' } });
        expect(pkg.stdout).toBe(`${snippet}Install it first: npm install -g axyome-statusline\n`);

        const lite = proc(h);
        await statuslineMain('axyome-lite statusline', ['--print-settings'], lite);
        expect(lite.stdout).toBe(settingsSnippet('axyome-lite statusline'));
        expect(fs.existsSync(path.join(lite.cacheHome, 'axyome-lite'))).toBe(false); // nothing read, nothing written
        expect(lite.refreshes + pkg.refreshes).toBe(0);
    });

    it('SLB-2 first update: no count and a refresh started; --refresh fills $XDG_CACHE_HOME/axyome-lite; next update: the true line', async () => {
        const h = todayHome();
        const first = proc(h, { stdinText: CTX });
        expect(await statuslineMain('axyome-statusline', [], first)).toBe(0);
        expect(first.stdout).toBe('💬 – tok today · ctx 85% ~\n');
        expect(first.refreshes).toBe(1);

        // RF-8: the refresh prints nothing.
        const refresh = proc(h, { cacheHome: first.cacheHome });
        expect(await statuslineMain('axyome-statusline', ['--refresh'], refresh)).toBe(0);
        expect(refresh.stdout + refresh.stderr).toBe('');
        const dir = path.join(first.cacheHome, 'axyome-lite');
        expect(fs.existsSync(path.join(dir, CACHE_FILE))).toBe(true);
        expect(loadUsageCache(dir).cache.refreshedAt).toBe(new Date(NOW_MS).toISOString());

        const next = proc(h, { stdinText: CTX, cacheHome: first.cacheHome });
        await statuslineMain('axyome-statusline', [], next);
        expect(next.stdout).toMatch(/^💬 [1-9]\d* · .+ tok today · ctx 85%\n$/);
        expect(next.refreshes).toBe(0);

        // The same figures as a refresh run directly.
        const direct = tmpDir();
        await refreshCache({ cacheDir: direct, now: () => NOW_MS, offsetMin: 0, alive: () => false, discover: () => discoverAll({ platform: 'linux', env: {}, home: h.home }) });
        expect(Object.keys(loadUsageCache(direct).cache.files).sort()).toEqual(Object.keys(loadUsageCache(dir).cache.files).sort());
    });

    it('SLB-3 a refresh that cannot write its folder reports on stderr, prints nothing, exit 0', async () => {
        const h = todayHome();
        const file = path.join(tmpDir(), 'not-a-dir');
        fs.writeFileSync(file, 'x');
        const p = proc(h, { cacheHome: file });
        expect(await statuslineMain('axyome-statusline', ['--refresh'], p)).toBe(0);
        expect(p.stdout).toBe('');
        expect(p.stderr).toMatch(/^axyome-statusline: refresh: /);
    });

    it('SLB-4 colours only on a terminal, never with --no-color or NO_COLOR', async () => {
        const { h, cacheHome } = await refreshed();
        const tty = proc(h, { stdinText: CTX, outIsTTY: true, cacheHome });
        await statuslineMain('axyome-statusline', [], tty);
        expect(tty.stdout).toContain('ctx \u001b[31m85%\u001b[0m');

        const plain = proc(h, { stdinText: CTX, cacheHome });
        await statuslineMain('axyome-statusline', [], plain);
        const noFlag = proc(h, { stdinText: CTX, outIsTTY: true, cacheHome });
        await statuslineMain('axyome-statusline', ['--no-color'], noFlag);
        const noEnv = proc(h, { stdinText: CTX, outIsTTY: true, cacheHome });
        noEnv.env.NO_COLOR = '1';
        await statuslineMain('axyome-statusline', [], noEnv);
        for (const p of [plain, noFlag, noEnv]) {
            expect(p.stdout).not.toContain('\u001b[');
            expect(p.stdout).toContain('ctx 85%');
        }
    });

    it('SLB-5 a stdin that fails still prints the line, exit 0', async () => {
        const { h, cacheHome } = await refreshed();
        const p = proc(h, { cacheHome, readStdin: async () => { throw new Error('closed'); } });
        expect(await statuslineMain('axyome-statusline', [], p)).toBe(0);
        expect(p.stderr).toBe('axyome-statusline: stdin: closed\n');
        expect(p.stdout).toMatch(/^💬 [1-9]\d* · .+ tok today\n$/);
    });

    it('SLB-6 --help prints the usage and reads nothing', async () => {
        const p = proc(todayHome(), { readStdin: async () => { throw new Error('must not read'); } });
        expect(await statuslineMain('axyome-statusline', ['--help'], p)).toBe(0);
        expect(p.stdout).toContain('axyome-statusline --print-settings');
        expect(p.stdout).not.toContain('--budget-ms');
        expect(p.stderr).toBe('');
    });
});

describe('readAll', () => {
    it('SLB-7 reads a stream to its end; a terminal gives ""; a stream that never ends gives what came, then is destroyed', async () => {
        const s = new PassThrough();
        const got = readAll(s as unknown as Parameters<typeof readAll>[0]);
        s.write('{"a":');
        s.end('1}');
        expect(await got).toBe('{"a":1}');

        const tty = Object.assign(new PassThrough(), { isTTY: true });
        expect(await readAll(tty as unknown as Parameters<typeof readAll>[0])).toBe('');

        const open = new PassThrough();
        const partial = readAll(open as unknown as Parameters<typeof readAll>[0], 20);
        open.write('{"x"');
        expect(await partial).toBe('{"x"');
        expect(open.destroyed).toBe(true);
    });
});

describe('the background start', () => {
    it('SLB-10 startDetached runs <node> <script> <args> detached, output ignored, not waited for; nodeProcess restarts this script', () => {
        const calls: { cmd: string; args: readonly string[]; opts: unknown }[] = [];
        let unrefs = 0;
        const spawn: SpawnFn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { unref: () => { unrefs += 1; } }; };
        startDetached('/usr/bin/node', '/x/dist/cli.js', ['statusline', '--refresh'], spawn);
        expect(calls).toEqual([{ cmd: '/usr/bin/node', args: ['/x/dist/cli.js', 'statusline', '--refresh'], opts: { detached: true, stdio: 'ignore', windowsHide: true } }]);
        expect(unrefs).toBe(1);
        expect(typeof nodeProcess(['--refresh']).startRefresh).toBe('function');
    });
});

describe('the commands', () => {
    it('SLB-8 `axyome-lite statusline` and `axyome-statusline` print the same line', async () => {
        const { h, cacheHome } = await refreshed();
        const lite = proc(h, { stdinText: CTX, cacheHome });
        const code = await runCli(['statusline'], { out: () => undefined, err: () => undefined, statusline: lite });
        expect(code).toBe(0);
        const pkg = proc(h, { stdinText: CTX, cacheHome });
        expect(await runStatuslineCli([], pkg)).toBe(0);
        expect(lite.stdout).toBe(pkg.stdout);
        expect(lite.stdout).toMatch(/ctx 85%\n$/);
        expect(COMMAND).toBe('axyome-statusline');

        const help = { out: '' };
        await runCli(['--help'], { out: (s) => { help.out += s; }, err: () => undefined });
        expect(help.out).toContain('axyome-lite statusline [--print-settings] [--no-color]');
        expect(help.out).not.toContain('--budget-ms');
    });

    it('SLB-9 the package: same version as Axyome Lite, MIT, one bin, only the bundle, README and licence published, no dependencies', () => {
        const lite = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string; files: string[] };
        const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'axyome-statusline', 'package.json'), 'utf8')) as Record<string, unknown>;
        expect(pkg.name).toBe('axyome-statusline');
        expect(pkg.version).toBe(lite.version);
        expect(pkg.license).toBe('MIT');
        expect(pkg.bin).toEqual({ 'axyome-statusline': 'dist/cli.js' });
        expect(pkg.files).toEqual(['dist/cli.js', 'README.md', 'LICENSE']);
        expect(pkg.dependencies).toBeUndefined();
        expect(pkg.engines).toEqual({ node: '>=18' });
        expect(fs.readFileSync(path.join(ROOT, 'axyome-statusline', 'LICENSE'), 'utf8')).toBe(fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'));
        // The Lite extension and npm package do not ship the folder.
        expect(lite.files.some((f) => f.startsWith('axyome-statusline'))).toBe(false);
        const readme = fs.readFileSync(path.join(ROOT, 'axyome-statusline', 'README.md'), 'utf8');
        expect(readme).toContain('"command": "axyome-statusline"');
        expect(readme).toMatch(/no network calls/);
        expect(readme).not.toMatch(/\$\s?\d/);
        expect(readme).not.toContain('--budget-ms');
    });
});
