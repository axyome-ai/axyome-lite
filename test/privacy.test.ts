/** P-1…P-3: no network code, no runtime dependencies, writes only to the export target. */
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { beforeAll, describe, expect, it } from 'vitest';
import * as os from 'os';
import { spawnSync } from 'child_process';
import { runCli } from '../src/cli';
import { discoverAll } from '../src/locate';
import { renderWrappedSvg } from '../src/render/wrapped-svg';
import { collectWrapped, wrappedTokens } from '../src/stats/wrapped';
import { EXPECTED, NOW_MS, makeTmpHome, tmpDir } from './helpers';

const ROOT = path.join(__dirname, '..');

beforeAll(async () => {
    const b = (await import(pathToFileURL(path.join(ROOT, 'scripts', 'build.mjs')).href)) as { buildAll(): Promise<void> };
    await b.buildAll();
}, 120_000);

describe('privacy', () => {
    it('P-1 the three bundles contain no network module and no fetch', () => {
        for (const f of ['extension.js', 'cli.js', 'usage-worker.js']) {
            const text = fs.readFileSync(path.join(ROOT, 'dist', f), 'utf8');
            expect(text.length).toBeGreaterThan(1000);
            expect(text).not.toMatch(/require\("(?:node:)?(?:http|https|http2|net|tls|dns|dgram|undici)"\)/);
            expect(text).not.toMatch(/\bfetch\(/);
        }
        // The usage worker needs only these Node modules (os: since 0.4.2 it lists the chats itself, from the home folder).
        const worker = fs.readFileSync(path.join(ROOT, 'dist', 'usage-worker.js'), 'utf8');
        const mods = [...new Set([...worker.matchAll(/require\("(?:node:)?([a-z_]+)"\)/g)].map((m) => m[1]))].sort();
        expect(mods).toEqual(['crypto', 'fs', 'os', 'path', 'worker_threads']);
        // The Chats panel page is inlined into extension.js, so the scan above covers it too.
        const ext = fs.readFileSync(path.join(ROOT, 'dist', 'extension.js'), 'utf8');
        expect(ext).toContain('acquireVsCodeApi');
        expect(ext).not.toMatch(/XMLHttpRequest|new WebSocket|EventSource|sendBeacon/);
        // The axyome-statusline package's bundle: the same bans, and only these Node modules.
        const sl = fs.readFileSync(path.join(ROOT, 'axyome-statusline', 'dist', 'cli.js'), 'utf8');
        expect(sl.startsWith('#!/usr/bin/env node')).toBe(true);
        expect(sl).not.toMatch(/require\("(?:node:)?(?:http|https|http2|net|tls|dns|dgram|undici)"\)/);
        expect(sl).not.toMatch(/\bfetch\(|XMLHttpRequest|new WebSocket/);
        expect(sl).not.toMatch(/sourceMappingURL/);
        const slMods = [...new Set([...sl.matchAll(/require\("(?:node:)?([a-z_]+)"\)/g)].map((m) => m[1]))].sort();
        expect(slMods).toEqual(['child_process', 'crypto', 'fs', 'os', 'path']); // child_process: the background refresh
    });

    it('P-5 the built axyome-statusline in a fresh process: prints at once, refreshes in the background, then prints the figures', async () => {
        const h = makeTmpHome();
        const recent = Date.now() - 60_000;
        for (const f of Object.values(h.files)) { fs.utimesSync(f, recent / 1000, recent / 1000); }
        const cache = tmpDir();
        const bin = path.join(ROOT, 'axyome-statusline', 'dist', 'cli.js');
        const run = () => spawnSync(process.execPath, [bin], {
            input: JSON.stringify({ context_window: { used_percentage: 34 } }),
            env: { PATH: process.env.PATH, HOME: h.home, USERPROFILE: h.home, XDG_CACHE_HOME: cache, XDG_CONFIG_HOME: path.join(h.home, '.config') },
            encoding: 'utf8',
            timeout: 10_000,
        });
        const first = run();
        expect(first.status).toBe(0);
        expect(first.stderr).toBe('');
        expect(first.stdout).toBe('💬 – tok today · ctx 34% ~\n');
        // The detached refresh writes the cache with its refresh time.
        const file = path.join(cache, 'axyome-lite', 'usage-cache-v1.json');
        const until = Date.now() + 10_000;
        const done = (): boolean => { try { return typeof (JSON.parse(fs.readFileSync(file, 'utf8')) as { refreshedAt?: unknown }).refreshedAt === 'string'; } catch { return false; } };
        while (!done() && Date.now() < until) { await new Promise((r) => setTimeout(r, 100)); }
        expect(done()).toBe(true);
        const second = run();
        expect(second.status).toBe(0);
        expect(second.stdout).toMatch(/^💬 \d+ · \S+( \S)? tok( today)? · ctx 34%\n$/);
        const v = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
        expect(v.stdout).toBe(`${(JSON.parse(fs.readFileSync(path.join(ROOT, 'axyome-statusline', 'package.json'), 'utf8')) as { version: string }).version}\n`);
    }, 20_000);

    it('P-2 no runtime dependencies', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> };
        expect(pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0).toBe(true);
    });

    it('P-3 an export writes exactly once, to the -o target', async () => {
        const h = makeTmpHome();
        const writes: string[] = [];
        const dest = path.join(tmpDir(), 'one.md');
        const code = await runCli(['export', `claude:${EXPECTED.sessionIds.claude}`, '-o', dest], {
            out: () => undefined, err: () => undefined, now: NOW_MS,
            discover: { platform: 'linux', env: {}, home: h.home },
            writeFile: (f) => { writes.push(f); },
        });
        expect(code).toBe(0);
        expect(writes).toEqual([path.resolve(dest)]);
    });
});

describe('privacy: wrapped', () => {
    it('P-3b wrapped writes exactly the two -o targets, nothing else', async () => {
        const h = makeTmpHome();
        const at = new Date(NOW_MS - 3600_000);
        for (const f of Object.values(h.files)) { fs.utimesSync(f, at, at); }
        const writes: string[] = [];
        const dir = tmpDir();
        const year = new Date(NOW_MS).getFullYear();
        const code = await runCli(['wrapped', '-o', dir], {
            out: () => undefined, err: () => undefined, now: NOW_MS,
            discover: { platform: 'linux', env: {}, home: h.home },
            writeFile: (f) => { writes.push(f); },
        });
        expect(code).toBe(0);
        expect(writes).toEqual([path.join(path.resolve(dir), `axyome-wrapped-${year}.svg`), path.join(path.resolve(dir), `axyome-wrapped-${year}.html`)]);
    });

    it('P-4 the card from a real home holds no home path, user name, project or chat title', async () => {
        const h = makeTmpHome();
        const at = new Date(NOW_MS - 3600_000);
        for (const f of Object.values(h.files)) { fs.utimesSync(f, at, at); }
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const year = new Date(NOW_MS).getFullYear();
        const s = collectWrapped(d.sessions, { year });
        expect(s.total).toBe(6);
        const svg = renderWrappedSvg(s, await wrappedTokens(d.sessions, { year, now: NOW_MS, claudeSubagentFiles: d.claudeSubagents }));
        const banned = [path.basename(h.home), 'demo-repo', 'other', 'Parser tests', 'hash-a', '.config', '.claude', '.codex', os.userInfo().username];
        for (const b of banned) { expect(svg, b).not.toContain(b); }
    });
});
