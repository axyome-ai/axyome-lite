/** P-6, P-7, X-2, X-3: the built said-yes, and its place in the public copy. */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { beforeAll, describe, expect, it } from 'vitest';
import { tmpDir } from './helpers';
import { chatHome } from './said-yes-fixtures';

const ROOT = path.join(__dirname, '..');
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(file).href)) as T;
let bin = '';

beforeAll(async () => {
    const b = await load<{ buildSaidYes(outfile: string): Promise<string> }>(path.join(ROOT, 'said-yes', 'build.mjs'));
    bin = await b.buildSaidYes(path.join(tmpDir('said-yes-build-'), 'cli.js'));
}, 60_000);

describe('the built said-yes', () => {
    it('P-6 no network module, no fetch, only these Node modules, under 80 KB', () => {
        const text = fs.readFileSync(bin, 'utf8');
        expect(text.startsWith('#!/usr/bin/env node')).toBe(true);
        expect(text).not.toMatch(/\bfetch\(|XMLHttpRequest|new WebSocket|sourceMappingURL|\bimport\(/);
        const mods = [...new Set([...text.matchAll(/require\("(?:node:)?([a-z_0-9/]+)"\)/g)].map((m) => m[1]))].sort();
        expect(mods).toEqual(['fs', 'os', 'path', 'readline']);
        expect(text.length).toBeLessThan(80 * 1024);
    });

    it('P-7 in a fresh process it prints the number and writes nothing; its version is the package version', () => {
        const at = new Date(Date.now() - 60_000).toISOString();
        const { home } = chatHome([['go', at], ['yes, do it', at], ['why?', at]]);
        const cwd = tmpDir();
        const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home };
        const r = spawnSync(process.execPath, [bin], { cwd, env, encoding: 'utf8', timeout: 10_000 });
        expect([r.status, r.stderr]).toEqual([0, '']);
        expect(r.stdout).toContain('at least 2 times in 30 days');
        expect(fs.readdirSync(cwd)).toEqual([]);
        const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'said-yes', 'package.json'), 'utf8')) as { version: string; dependencies?: unknown };
        expect(spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' }).stdout).toBe(`${pkg.version}\n`);
        expect(pkg.dependencies).toBeUndefined();
    });

    it('P-8 the README says what to type when Windows PowerShell blocks npx', () => {
        expect(fs.readFileSync(path.join(ROOT, 'said-yes', 'README.md'), 'utf8')).toContain('`npx.cmd said-yes`');
    });
});

describe('the public copy', () => {
    it('X-2 the sources, the README, the licence and the tests are in it; the built file and the internal check are not', async () => {
        const m = await load<{ exportedFiles(root: string): string[] }>(path.join(ROOT, 'scripts', 'export-public.mjs'));
        const files = m.exportedFiles(ROOT).map((f) => f.split(path.sep).join('/'));
        for (const f of ['package.json', 'README.md', 'LICENSE', 'build.mjs', 'src/cli.ts', 'src/rule.ts']) { expect(files).toContain(`said-yes/${f}`); }
        expect(files).toContain('test/said-yes-rule.test.ts');
        expect(files.filter((f) => f.startsWith('said-yes/dist') || f.startsWith('scripts/said-yes'))).toEqual([]);
    });

    it('X-3 it builds every bundle on its own', async () => {
        const out = tmpDir('lite-public-');
        const m = await load<{ exportPublic(root: string, out: string): string[] }>(path.join(ROOT, 'scripts', 'export-public.mjs'));
        expect(m.exportPublic(ROOT, out).length).toBeGreaterThan(50);
        fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(out, 'node_modules'), 'junction');
        const b = await load<{ buildAll(): Promise<unknown> }>(path.join(out, 'scripts', 'build.mjs'));
        await b.buildAll();
        for (const f of ['dist/cli.js', 'dist/extension.js', 'dist/usage-worker.js', 'axyome-statusline/dist/cli.js']) {
            expect(fs.statSync(path.join(out, f)).size, f).toBeGreaterThan(1000);
        }
        const s = await load<{ buildSaidYes(): Promise<string> }>(path.join(out, 'said-yes', 'build.mjs'));
        expect(fs.statSync(await s.buildSaidYes()).size).toBeGreaterThan(1000);
    }, 60_000);
});
