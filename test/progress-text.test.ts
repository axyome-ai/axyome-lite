/** PB-T1, PB-T2: the words of every progress bar, and the command line's bar. */
import { describe, expect, it } from 'vitest';
import { cliProgressBar, progressPercent, progressText, timeLeftText } from '../src/render/progress-text';

describe('progressText', () => {
    it('PB-T1 the count, the percent and the time left once it can be estimated', () => {
        // 312 done, 40 of them from the cache (free): the rate counts the 272 really read.
        const s = { done: 312, total: 1231, fromCache: 40, elapsedMs: 10_000 };
        // rate = (312 - 40) / 10 s = 27.2 /s; left = 919 / 27.2 ≈ 33.8 s → under a minute
        expect(progressText(s)).toBe('Reading 312 of 1,231 chats (40 from cache) · 25 % · less than a minute left');
        // a slower scan: 100 read in 60 s, 900 left → 540 s = 9 min
        expect(progressText({ done: 100, total: 1000, elapsedMs: 60_000 })).toBe('Reading 100 of 1,000 chats · 10 % · about 9 min left');
        // before 3 s: no time left
        expect(progressText({ ...s, elapsedMs: 2000 })).toBe('Reading 312 of 1,231 chats (40 from cache) · 25 %');
        // below 5 % done: no time left
        expect(timeLeftText({ done: 30, total: 1000, elapsedMs: 60_000 })).toBeUndefined();
        expect(progressText({ done: 30, total: 1000, elapsedMs: 60_000 })).toBe('Reading 30 of 1,000 chats · 3 %');
        // everything so far came from the cache: no rate, so no time left
        expect(timeLeftText({ done: 100, total: 1000, fromCache: 100, elapsedMs: 10_000 })).toBeUndefined();
    });

    it('PB-T2 no total, the end, the noun and verb; the CLI bar has exactly `width` cells', () => {
        expect(progressText({ done: 0, total: 0 })).toBe('Looking for chats…');
        expect(progressText({ done: 20, total: 20 })).toBe('');
        expect(progressText({ done: 400, total: 1231, noun: 'titles' })).toBe('Reading 400 of 1,231 titles · 32 %');
        expect(progressText({ done: 3, total: 4, verb: 'Exporting' })).toBe('Exporting 3 of 4 chats · 75 %');
        expect(progressPercent({ done: 130, total: 100 })).toBe(100);
        expect(progressPercent({ done: 5, total: 0 })).toBe(0);

        const bar = cliProgressBar({ done: 312, total: 1231 }, 20);
        expect(bar).toBe('[#####---------------] 312/1,231 chats');
        expect(bar.slice(1, 21)).toHaveLength(20);
        expect(cliProgressBar({ done: 1231, total: 1231 }, 20).startsWith(`[${'#'.repeat(20)}]`)).toBe(true);
        expect(cliProgressBar({ done: 0, total: 0 }, 10)).toBe('[----------] looking for chats...');
        expect(cliProgressBar({ done: 100, total: 1000, elapsedMs: 60_000 }, 10)).toBe('[#---------] 100/1,000 chats - about 9 min left');
        // ASCII only: the line goes to any terminal
        expect(/^[\x20-\x7e]*$/.test(cliProgressBar({ done: 500, total: 1000, elapsedMs: 120_000 }))).toBe(true);
    });
});
