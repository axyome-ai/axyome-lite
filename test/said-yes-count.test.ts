/** N-1…N-6: the 30-day window, the best day and the totals, in local time. */
import { describe, expect, it } from 'vitest';
import { countGoAheads } from '../said-yes/src/count';
import type { Reply } from '../said-yes/src/replies';

const NOW = new Date(2026, 2, 31, 15, 0).getTime();
const reply = (text: string, ...local: [number, number, number, number, number]): Reply => ({ text, ai: 'Ready.', at: new Date(...local).toISOString() });

describe('countGoAheads', () => {
    it('N-1 counts today and 29 days ago', () => {
        const c = countGoAheads([reply('go', 2026, 2, 31, 9, 0), reply('go', 2026, 2, 2, 0, 0)], NOW, 30);
        expect(c.goAheads).toBe(2);
        expect([c.from, c.to]).toEqual(['2026-03-02', '2026-03-31']);
    });
    it('N-2 leaves out 30 days ago, and anything after now', () => {
        const c = countGoAheads([reply('go', 2026, 2, 1, 23, 59), reply('go', 2026, 2, 31, 15, 1)], NOW, 30);
        expect([c.goAheads, c.replies]).toEqual([0, 0]);
    });
    it('N-3 23:59 and 00:01 are two days', () => {
        const c = countGoAheads([reply('go', 2026, 2, 10, 23, 59), reply('go', 2026, 2, 11, 0, 1)], NOW, 30);
        expect(c.goAheads).toBe(2);
        expect(c.bestDay?.count).toBe(1);
    });
    it('N-4 with two best days, the later one', () => {
        expect(countGoAheads([reply('go', 2026, 2, 12, 9, 0), reply('yes', 2026, 2, 10, 9, 0)], NOW, 30).bestDay).toEqual({ date: '2026-03-12', count: 1 });
    });
    it('N-5 no replies', () => {
        expect(countGoAheads([], NOW, 30)).toEqual({ from: '2026-03-02', to: '2026-03-31', days: 30, goAheads: 0, replies: 0, bestDay: null });
    });
    it('N-6 3 of 5', () => {
        const c = countGoAheads(['go', 'yes', 'push it', 'why?', 'add a test'].map((t, i) => reply(t, 2026, 2, 20, 9, i)), NOW, 30);
        expect([c.goAheads, c.replies, c.bestDay?.count]).toEqual([3, 5, 3]);
    });
});
