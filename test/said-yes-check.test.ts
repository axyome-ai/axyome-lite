/** K-1…K-6: the sample a person judges, and the three numbers. */
import { describe, expect, it } from 'vitest';
import { checkLine, drawSample, scoreCheck, type SampleRow } from '../said-yes/src/check';
import type { Reply } from '../said-yes/src/replies';

const replies = (yes: number, no: number): Reply[] => [
    ...Array.from({ length: yes }, (_, i): Reply => ({ at: '', ai: '', text: `go ${i + 1}` })),
    ...Array.from({ length: no }, (_, i): Reply => ({ at: '', ai: '', text: `why number ${i + 1}?` })),
];
const sides = (rows: SampleRow[] | null): number[] => [rows!.filter((r) => r.counted).length, rows!.filter((r) => !r.counted).length];
const rows = (...counted: boolean[]): SampleRow[] => counted.map((c) => ({ counted: c, reply: { at: '', ai: '', text: '' } }));

describe('check', () => {
    it('K-1 25 and 25, mixed, no reply twice, the same for the same seed', () => {
        const s = drawSample(replies(40, 60), 1)!;
        expect(sides(s)).toEqual([25, 25]);
        expect(new Set(s.map((r) => r.reply.text)).size).toBe(50);
        expect(s.slice(0, 25).some((r) => !r.counted)).toBe(true);
        expect(drawSample(replies(40, 60), 1)).toEqual(s);
        expect(drawSample(replies(40, 60), 2)).not.toEqual(s);
    });
    it('K-2 all of a side with fewer than 25', () => {
        expect(sides(drawSample(replies(12, 60), 1))).toEqual([12, 25]);
    });
    it('K-3 too few on one side', () => {
        expect(drawSample(replies(9, 60), 1)).toBeNull();
        expect(drawSample(replies(60, 9), 1)).toBeNull();
        expect(drawSample(replies(10, 10), 1)).toHaveLength(20);
    });
    it('K-4 the exact three numbers', () => {
        expect(scoreCheck(rows(true, true, true, false, false), [true, true, false, false, true]))
            .toEqual({ rows: 5, agreed: 3, counted: 3, countedRight: 2, leftOut: 2, leftOutRight: 1 });
    });
    it('K-5 the line holds numbers and the version only', () => {
        const s = scoreCheck([{ counted: true, reply: { at: '', ai: 'zebra', text: 'go zebra' } }], [true]);
        expect(checkLine(s, '0.1.0')).toBe('said-yes check 0.1.0: agreed 1 of 1, counted right 1 of 1, left out right 0 of 0');
    });
    it('K-6 a rule that never counts cannot pass', () => {
        const s = scoreCheck(rows(...Array<boolean>(50).fill(false)), Array.from({ length: 50 }, (_, i) => i < 25));
        expect(s.leftOutRight / s.leftOut).toBeLessThan(0.8);
        expect(s.counted).toBe(0);
    });
});
