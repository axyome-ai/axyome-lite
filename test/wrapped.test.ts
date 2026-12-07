/** W-1…W-9: the yearly figures of "My AI coding year", from file metadata and the token reader. */
import * as fs from 'fs';
import { describe, expect, it } from 'vitest';
import { discoverAll } from '../src/locate';
import type { Assistant, SessionRef } from '../src/model';
import { sumRecentTokens } from '../src/stats/tokens';
import { claudeRetentionNote, collectWrapped, parseYear, wrappedTokens } from '../src/stats/wrapped';
import { NOW_MS, makeTmpHome } from './helpers';

/** A ref changed at local y-m-d h:00 (month 1-12). */
let seq = 0;
const ref = (assistant: Assistant, y: number, m: number, d: number, h = 12): SessionRef => {
    seq += 1;
    return { assistant, id: `${assistant}:${seq}`, file: `/x/${seq}.jsonl`, size: 100, mtimeMs: new Date(y, m - 1, d, h).getTime() };
};

describe('wrapped stats', () => {
    it('W-1 counts per assistant only the chats last changed in the year', () => {
        const refs = [
            ref('copilot', 2026, 1, 5), ref('copilot', 2026, 6, 1), ref('copilot', 2025, 12, 31, 23),
            ref('claude', 2026, 2, 1), ref('claude', 2026, 2, 2), ref('claude', 2026, 12, 31, 23), ref('claude', 2027, 1, 1, 0),
            ref('codex', 2026, 3, 3), ref('codex', 2025, 3, 3),
        ];
        const s = collectWrapped(refs, { year: 2026 });
        expect(s.perAssistant).toEqual({ copilot: 2, claude: 3, codex: 1 });
        expect(s.total).toBe(6);
        expect(s.year).toBe(2026);
        expect(s.firstDate).toBe('2026-01-05');
        expect(s.lastDate).toBe('2026-12-31');
    });

    it('W-2 three chats on the same local day are one active day', () => {
        const s = collectWrapped([ref('copilot', 2026, 4, 9, 1), ref('claude', 2026, 4, 9, 12), ref('codex', 2026, 4, 9, 23)], { year: 2026 });
        expect(s.activeDays).toBe(1);
        expect(s.total).toBe(3);
        expect(s.longestStreak).toBe(1);
    });

    it('W-3 a streak runs across a month boundary; a gap ends it', () => {
        const s = collectWrapped([
            ref('claude', 2026, 1, 10), ref('claude', 2026, 1, 11),
            ref('claude', 2026, 1, 31), ref('copilot', 2026, 2, 1), ref('codex', 2026, 2, 2),
            ref('claude', 2026, 2, 4),
        ], { year: 2026 });
        expect(s.longestStreak).toBe(3);
        expect(s.activeDays).toBe(6);
    });

    it('W-4 ties go to the earliest month and the earliest weekday', () => {
        // 2026-03-02 and 2026-05-04 are Mondays; 2026-03-06 and 2026-05-08 are Fridays. March 2, May 2; Monday 2, Friday 2.
        const s = collectWrapped([ref('claude', 2026, 3, 2), ref('claude', 2026, 3, 6), ref('claude', 2026, 5, 4), ref('claude', 2026, 5, 8)], { year: 2026 });
        expect(new Date(2026, 2, 2).getDay()).toBe(1);
        expect(new Date(2026, 2, 6).getDay()).toBe(5);
        expect(s.busiestMonth).toBe(3);
        expect(s.busiestWeekday).toBe(1);
    });

    it('W-5 the year\'s tokens equal the token reader over the same window; Copilot is null', async () => {
        const h = makeTmpHome();
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const year = new Date(NOW_MS).getFullYear();
        // The fixture files are dated just before "now", inside the year.
        for (const s of d.sessions) { fs.utimesSync(s.file, new Date(NOW_MS - 3600_000), new Date(NOW_MS - 3600_000)); }
        const refs = d.sessions.map((s) => ({ ...s, mtimeMs: NOW_MS - 3600_000 }));
        const t = await wrappedTokens(refs, { year, now: NOW_MS });
        const start = new Date(year, 0, 1).getTime();
        const same = await sumRecentTokens(refs, { hours: (NOW_MS - start) / 3600_000, now: NOW_MS });
        expect(t.claude).toEqual(same.claude);
        expect(t.codex).toEqual(same.codex);
        expect(t.claude?.total).toBeGreaterThan(0);
        expect(t.codex?.total).toBeGreaterThan(0);
        expect(t.copilot).toBeNull();
        // A past year is cut at 31 December: none of these November records falls in it.
        const past = await wrappedTokens(refs, { year: year - 1, now: NOW_MS });
        expect(past.claude?.total ?? 0).toBe(0);
    });

    it('W-6 a year with no chat gives zero and nulls', () => {
        const s = collectWrapped([ref('claude', 2025, 6, 1)], { year: 2026 });
        expect(s.total).toBe(0);
        expect(s.activeDays).toBe(0);
        expect(s.longestStreak).toBe(0);
        expect(s.busiestMonth).toBeNull();
        expect(s.busiestWeekday).toBeNull();
        expect(s.firstDate).toBeNull();
    });

    it('W-7 the retention note: all Claude chats recent → true; one older → false; no Claude → false', () => {
        const now = new Date(2026, 10, 28, 12).getTime();
        const recent = { ...ref('claude', 2026, 11, 20), mtimeMs: now - 5 * 86_400_000 };
        const old = { ...ref('claude', 2026, 9, 1), mtimeMs: now - 60 * 86_400_000 };
        expect(claudeRetentionNote([recent, ref('copilot', 2026, 1, 1)], now)).toBe(true);
        expect(claudeRetentionNote([recent, old], now)).toBe(false);
        expect(claudeRetentionNote([ref('copilot', 2026, 1, 1), ref('codex', 2026, 1, 1)], now)).toBe(false);
    });

    it('W-8 parseYear accepts 2020…this year; absent means this year', () => {
        const now = new Date(2026, 10, 28).getTime();
        expect(() => parseYear('abc', now)).toThrow(/--year must be between 2020 and 2026/);
        expect(() => parseYear('2019', now)).toThrow(/--year/);
        expect(() => parseYear('2027', now)).toThrow(/--year/);
        expect(() => parseYear('20266', now)).toThrow(/--year/);
        expect(parseYear(undefined, now)).toBe(2026);
        expect(parseYear('2024', now)).toBe(2024);
    });

    it('W-9 an aborted signal stops the token read before every file is opened', async () => {
        const h = makeTmpHome();
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const year = new Date(NOW_MS).getFullYear();
        const refs = d.sessions.map((s) => ({ ...s, mtimeMs: NOW_MS - 3600_000 }));
        const readable = refs.filter((r) => r.assistant !== 'copilot').length;
        expect(readable).toBeGreaterThan(0);
        const t = await wrappedTokens(refs, { year, now: NOW_MS, signal: { aborted: true } });
        expect(t.filesRead).toBeLessThan(readable);
        expect(t.filesRead).toBe(0);
    });
});

describe('wrappedTokens progress (PB-10)', () => {
    it('PB-T10 onProgress rises to the total; an abort stops early with the totals so far', async () => {
        const h = makeTmpHome();
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const year = new Date(NOW_MS).getFullYear();
        const refs = d.sessions.map((s) => ({ ...s, mtimeMs: NOW_MS - 3600_000 }));
        const seen: [number, number][] = [];
        const t = await wrappedTokens(refs, { year, now: NOW_MS, onProgress: (done, total) => seen.push([done, total]) });
        const total = refs.filter((r) => r.assistant !== 'copilot').length;
        expect(total).toBeGreaterThan(1);
        expect(seen.map(([, n]) => n)).toEqual(seen.map(() => total));
        expect(seen.map(([x]) => x)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
        expect(t.filesRead).toBe(total);
        // an abort after the first file
        const signal = { aborted: false };
        const cut = await wrappedTokens(refs, { year, now: NOW_MS, signal, onProgress: () => { signal.aborted = true; } });
        expect(cut.filesRead).toBe(1);
    });
});
