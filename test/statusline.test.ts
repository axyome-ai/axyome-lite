/** SL-1…SL-10, RF-1…RF-6 and the width check: the `statusline` command for Claude Code, on a temporary home (platform linux). */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { discoverAll } from '../src/locate';
import { statuslineCacheDir } from '../src/statusline/cache-dir';
import { EMPTY_LINE, formatPendingLine, formatStatusLine, MAX_WIDTH } from '../src/statusline/format';
import { parseStatusInput } from '../src/statusline/input';
import { LOCK_FILE, LOCK_STALE_MS, takeRefreshLock } from '../src/statusline/refresh';
import { printFromCache, refreshCache, SAVE_EVERY_MS, STALE_MS, type PrintIo, type RefreshIo } from '../src/statusline/run';
import { todayRefs } from '../src/statusline/today';
import { CACHE_FILE, emptyCache, loadUsageCache, saveUsageCache } from '../src/usage/cache';
import { scanUsage, usageRefs } from '../src/usage/scan';
import { statusFigures, type StatusFigures } from '../src/usage/status-figures';
import type { SummaryIo, UsageRef } from '../src/usage/summary';
import { NOW_MS, makeTmpHome, setMtime, tmpDir, type TmpHome } from './helpers';

const figures = (over: Partial<StatusFigures> = {}): StatusFigures => ({
    todayBy: {
        copilot: { prompts: 20, tokens: 234_567, credits: 3.5 },
        claude: { prompts: 12, tokens: 900_000, credits: null },
        codex: { prompts: 10, tokens: 100_000, credits: null },
    },
    now: NOW_MS,
    ...over,
});
const fiveHour = { at: '2026-11-20T11:00:00.000Z', windows: [{ minutes: 300, usedPercent: 37.2, resetsAt: '2026-11-20T14:00:00.000Z' }, { minutes: 10_080, usedPercent: 12, resetsAt: '2026-11-25T00:00:00.000Z' }] };

const ref = (file: string, mtimeMs: number): UsageRef => ({ assistant: 'claude', id: file, file, size: 1, mtimeMs });

/** A home whose chat files were all written one hour before "now", except `old`, written two days before. */
function todayHome(): { h: TmpHome; old: string } {
    const h = makeTmpHome();
    for (const f of Object.values(h.files)) { setMtime(f, NOW_MS - 3600_000); }
    setMtime(h.files.copilotEmpty, NOW_MS - 2 * 86_400_000);
    return { h, old: h.files.copilotEmpty };
}

/** Counts every chat-file read the scan makes. */
function countingIo(): SummaryIo & { reads: number } {
    const c = {
        reads: 0,
        readFile(file: string): Buffer { c.reads += 1; return fs.readFileSync(file); },
        readRange(file: string, start: number, end: number): Buffer {
            c.reads += 1;
            return fs.readFileSync(file).subarray(start, end);
        },
    };
    return c;
}

function refreshIo(h: TmpHome, cacheDir: string, extra: Partial<RefreshIo> = {}): RefreshIo {
    return { cacheDir, now: () => NOW_MS, offsetMin: 0, pid: 4242, alive: () => false, discover: () => discoverAll({ platform: 'linux', env: {}, home: h.home }), ...extra };
}

function printIo(cacheDir: string, extra: Partial<PrintIo> = {}): PrintIo & { stdout: string; stderr: string; refreshes: number } {
    const o = {
        stdout: '', stderr: '', refreshes: 0,
        stdin: '',
        out(s: string) { o.stdout += s; },
        err(s: string) { o.stderr += s; },
        cacheDir,
        now: () => NOW_MS,
        offsetMin: 0,
        startRefresh: () => { o.refreshes += 1; },
        ...extra,
    };
    return o;
}

describe('parseStatusInput', () => {
    it('SL-1 the documented shape gives the context use and the session', () => {
        const text = JSON.stringify({
            hook_event_name: 'Status', session_id: 'abc123', transcript_path: '/home/u/.claude/projects/p/abc123.jsonl', cwd: '/home/u/p',
            model: { id: 'claude-opus-5-5', display_name: 'Opus' }, version: '2.1.0',
            context_window: { used_percentage: 34, context_window_size: 200000 },
            cost: { total_cost_usd: 0.01 },
        });
        expect(parseStatusInput(text)).toEqual({ contextPct: 34, sessionId: 'abc123', transcriptPath: '/home/u/.claude/projects/p/abc123.jsonl' });
    });

    it('SL-2 empty, not JSON, or null fields give an empty result and never throw', () => {
        for (const t of ['', 'not json', '{"context_window": null}', 'null', '[]', '{"context_window": {"used_percentage": "34"}}']) {
            expect(parseStatusInput(t)).toEqual({});
        }
    });
});

describe('todayRefs', () => {
    it('SL-3 keeps only files written since local midnight (offset -300 minutes)', () => {
        // 12:00 local at UTC-5 is 17:00Z; local midnight is 05:00Z.
        const now = Date.parse('2026-11-20T17:00:00.000Z');
        const before = ref('before', Date.parse('2026-11-20T04:59:00.000Z'));
        const after = ref('after', Date.parse('2026-11-20T05:01:00.000Z'));
        expect(todayRefs([before, after], now, -300).map((r) => r.file)).toEqual(['after']);
    });
});

describe('statuslineCacheDir', () => {
    it('SL-4 the operating system cache folder', () => {
        expect(statuslineCacheDir({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, 'win32', 'C:\\Users\\u')).toBe('C:\\Users\\u\\AppData\\Local\\axyome-lite');
        expect(statuslineCacheDir({}, 'win32', 'C:\\Users\\u')).toBe('C:\\Users\\u\\AppData\\Local\\axyome-lite');
        expect(statuslineCacheDir({}, 'darwin', '/Users/u')).toBe('/Users/u/Library/Caches/axyome-lite');
        expect(statuslineCacheDir({}, 'linux', '/home/u')).toBe('/home/u/.cache/axyome-lite');
        expect(statuslineCacheDir({ XDG_CACHE_HOME: '/tmp/xdg' }, 'linux', '/home/u')).toBe('/tmp/xdg/axyome-lite');
    });
});

describe('formatStatusLine', () => {
    it('SL-5 prompts, tokens, context use and the live Codex window', () => {
        expect(formatStatusLine(figures({ codexLimits: fiveHour }), { contextPct: 34 })).toBe('💬 42 · 1.2 M tok today · ctx 34% · Codex 37% (5-hour)');
    });

    it('SL-6 nothing from stdin, no Codex window, stale figures', () => {
        expect(formatStatusLine(figures(), {}, { stale: true })).toBe('💬 42 · 1.2 M tok today ~');
    });

    it('colour paints only the percentages, and only when asked', () => {
        const line = formatStatusLine(figures({ codexLimits: fiveHour }), { contextPct: 85 }, { color: true });
        expect(line).toBe('💬 42 · 1.2 M tok today · ctx \u001b[31m85%\u001b[0m · Codex \u001b[32m37%\u001b[0m (5-hour)');
    });

    it('width: the usual line keeps "today"; a line wider than 56 characters drops it', () => {
        expect([...formatStatusLine(figures({ codexLimits: fiveHour }), { contextPct: 34 })].length).toBeLessThanOrEqual(MAX_WIDTH);
        const big = figures({
            todayBy: { copilot: { prompts: 9000, tokens: 900e6, credits: 1 }, claude: { prompts: 900, tokens: 90e6, credits: null }, codex: { prompts: 99, tokens: 9e6, credits: null } },
            codexLimits: { at: fiveHour.at, windows: [{ minutes: 10_080, usedPercent: 100, resetsAt: '2026-11-25T00:00:00.000Z' }] },
        });
        const line = formatStatusLine(big, { contextPct: 100 }, { stale: true });
        expect(line).toBe('💬 9999 · 999.0 M tok · ctx 100% · Codex 100% (weekly) ~');
        expect([...line].length).toBeLessThanOrEqual(MAX_WIDTH);
        // Colours do not count toward the width.
        expect(formatStatusLine(figures({ codexLimits: fiveHour }), { contextPct: 34 }, { color: true })).toContain('tok today');
    });
});

describe('refreshCache', () => {
    it('SL-7 / RF-6 reads today\'s files only, saves them with the refresh time, and frees the lock', async () => {
        const { h, old } = todayHome();
        const dir = tmpDir();
        expect(await refreshCache(refreshIo(h, dir))).toBe('done');

        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const saved = loadUsageCache(dir).cache;
        expect(saved.refreshedAt).toBe(new Date(NOW_MS).toISOString());
        expect(Object.keys(saved.files)).not.toContain(old);
        expect(Object.keys(saved.files).sort()).toEqual(todayRefs(usageRefs(d), NOW_MS, 0).map((r) => r.file).sort());
        expect(fs.existsSync(path.join(dir, CACHE_FILE))).toBe(true);
        expect(fs.existsSync(path.join(dir, LOCK_FILE))).toBe(false);

        // The line printed from that cache = the figures of today's files (the old file's messages are dated today:
        // only its mtime says it is old).
        const all = await scanUsage(usageRefs(d).filter((r) => r.file !== old), {});
        const expected = formatStatusLine(statusFigures(Object.values(all.files), NOW_MS, 0), { contextPct: 12 });
        const o = printIo(dir, { stdin: JSON.stringify({ context_window: { used_percentage: 12 } }) });
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe(`${expected}\n`);
        expect(o.stdout).toMatch(/^💬 [1-9]\d* · .+ tok today · ctx 12%\n$/);
        expect(o.refreshes).toBe(0);
    });

    it('SL-8 a second refresh with unchanged files opens no chat file', async () => {
        const { h } = todayHome();
        const dir = tmpDir();
        await refreshCache(refreshIo(h, dir));
        const c = countingIo();
        expect(await refreshCache(refreshIo(h, dir, { summaryIo: c, headHash: () => { c.reads += 1; return undefined; } }))).toBe('done');
        expect(c.reads).toBe(0);
    });

    it('RF-5 progress is saved after each file read (at most once a second), with the old refresh time until the end', async () => {
        const { h } = todayHome();
        const dir = tmpDir();
        saveUsageCache(dir, { ...emptyCache(), refreshedAt: '2026-11-20T08:00:00.000Z' });
        // Each file read moves the clock one save interval on, so every read is followed by a save.
        let t = NOW_MS;
        const c = countingIo();
        const slow: SummaryIo = {
            readFile: (f) => { t += SAVE_EVERY_MS; return c.readFile!(f); },
            readRange: (f, a, b) => { t += SAVE_EVERY_MS; return c.readRange!(f, a, b); },
        };
        const saves: { files: number; refreshedAt?: string }[] = [];
        const spy = { ...fs, writeFileSync: (fd: number, body: string) => {
            const j = JSON.parse(body) as { files: object; refreshedAt?: string };
            saves.push({ files: Object.keys(j.files).length, refreshedAt: j.refreshedAt });
            fs.writeFileSync(fd, body);
        } } as unknown as RefreshIo['cacheFs'];
        expect(await refreshCache(refreshIo(h, dir, { now: () => t, summaryIo: slow, cacheFs: spy }))).toBe('done');
        const today = todayRefs(usageRefs(await discoverAll({ platform: 'linux', env: {}, home: h.home })), NOW_MS, 0).length;
        expect(today).toBeGreaterThan(2);
        // One save per file read (the last read's save and the final one may coincide), growing one file at a time.
        expect(saves.length).toBeGreaterThanOrEqual(today);
        expect(saves.slice(0, -1).map((x) => x.refreshedAt)).toEqual(saves.slice(0, -1).map(() => '2026-11-20T08:00:00.000Z'));
        expect(saves[0].files).toBe(1);
        expect(saves[saves.length - 1]).toEqual({ files: today, refreshedAt: new Date(t).toISOString() });
        expect(fs.existsSync(path.join(dir, LOCK_FILE))).toBe(false);
    });

    it('RF-5b a refresh that throws frees the lock', async () => {
        const { h } = todayHome();
        const dir = tmpDir();
        await expect(refreshCache(refreshIo(h, dir, { discover: async () => { throw new Error('boom'); } }))).rejects.toThrow('boom');
        expect(fs.existsSync(path.join(dir, LOCK_FILE))).toBe(false);
        expect(await refreshCache(refreshIo(h, dir))).toBe('done');
    });

    it('RF-4 the lock: a live refresh keeps it; a dead process or an old lock is taken over', async () => {
        const dir = tmpDir();
        const first = takeRefreshLock(dir, { now: NOW_MS, pid: 1, alive: () => true });
        expect(first).toBeDefined();
        expect(takeRefreshLock(dir, { now: NOW_MS + 1000, pid: 2, alive: () => true })).toBeUndefined();
        const { h } = todayHome();
        expect(await refreshCache(refreshIo(h, dir, { alive: () => true }))).toBe('busy');
        expect(fs.existsSync(path.join(dir, CACHE_FILE))).toBe(false);

        expect(takeRefreshLock(dir, { now: NOW_MS + 1000, pid: 3, alive: () => false })).toBeDefined(); // pid 1 is gone
        expect(takeRefreshLock(dir, { now: NOW_MS + 1000 + LOCK_STALE_MS, pid: 4, alive: () => true })).toBeDefined(); // too old
        fs.writeFileSync(path.join(dir, LOCK_FILE), 'not json');
        expect(takeRefreshLock(dir, { now: NOW_MS, pid: 5, alive: () => true })).toBeDefined(); // unreadable
    });
});

describe('printFromCache', () => {
    async function freshCache(age: number): Promise<{ dir: string; line: string }> {
        const { h } = todayHome();
        const dir = tmpDir();
        await refreshCache(refreshIo(h, dir, { now: () => NOW_MS - age }));
        const c = loadUsageCache(dir).cache;
        return { dir, line: formatStatusLine(statusFigures(Object.values(c.files), NOW_MS, 0), {}) };
    }

    it('RF-1 a recent cache: the line at once, no "~", no refresh; it never lists or opens a chat', async () => {
        const { dir, line } = await freshCache(5000);
        const o = printIo(dir);
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe(`${line}\n`);
        expect(o.stdout).toMatch(/^💬 [1-9]/);
        expect(o.refreshes).toBe(0);
        // PrintIo has no discovery and no chat reader: printing cannot list or open a chat file.
        expect(Object.keys(o)).not.toContain('discover');
    });

    it('RF-2 a cache older than 30 s: the same figures with "~", and one refresh started', async () => {
        const { dir, line } = await freshCache(STALE_MS + 10_000);
        const o = printIo(dir);
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe(`${line} ~\n`);
        expect(o.refreshes).toBe(1);
    });

    it('RF-3 no cache yet: no count (never a false 0), the context, "~", and a refresh started', async () => {
        const o = printIo(tmpDir(), { stdin: JSON.stringify({ context_window: { used_percentage: 12 } }) });
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe(`${formatPendingLine({ contextPct: 12 })}\n`);
        expect(o.stdout).toBe('💬 – tok today · ctx 12% ~\n');
        expect(o.refreshes).toBe(1);
    });

    it('SL-10 a cache that cannot be read prints the empty line, exit 0, the error on stderr', async () => {
        const broken = { existsSync: () => { throw new Error('boom'); } } as unknown as PrintIo['cacheFs'];
        const o = printIo(tmpDir(), { cacheFs: broken });
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe(`${EMPTY_LINE}\n`);
        expect(o.stderr).toBe('axyome-lite statusline: boom\n');
    });

    it('a refresh that cannot start still prints the line, exit 0', async () => {
        const o = printIo(tmpDir(), { startRefresh: () => { throw new Error('spawn failed'); } });
        expect(await printFromCache(o)).toBe(0);
        expect(o.stdout).toBe('💬 – tok today ~\n');
        expect(o.stderr).toBe('axyome-lite statusline: refresh: spawn failed\n');
    });
});
