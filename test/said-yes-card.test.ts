/** C-1…C-6: the text and the picture hold numbers and dates only. */
import { describe, expect, it } from 'vitest';
import { cardText, renderCardHtml, renderCardSvg } from '../said-yes/src/card';
import { countGoAheads, type Count } from '../said-yes/src/count';

const COUNT: Count = { from: '2026-03-02', to: '2026-03-31', days: 30, goAheads: 1234, replies: 5678, bestDay: { date: '2026-03-17', count: 23 } };

describe('card', () => {
    it('C-1 no chat text, secret, path or project name', () => {
        const now = new Date(2026, 2, 31, 15, 0).getTime();
        const at = new Date(2026, 2, 31, 9, 0).toISOString();
        const c = countGoAheads([
            { at, text: 'go', ai: 'Use key sk-ant-TESTTESTTEST in /home/anna/zebra-project' },
            { at, text: 'the password is hunter2', ai: 'Ready.' },
        ], now, 30);
        expect(c.goAheads).toBe(1);
        const shown = `${renderCardSvg(c)}\n${cardText(c)}`;
        for (const s of ['sk-ant', 'anna', 'zebra', 'hunter2', 'password']) { expect(shown, s).not.toContain(s); }
    });
    it('C-2 says "at least" and the number', () => {
        expect(renderCardSvg(COUNT)).toContain('>at least<');
        expect(renderCardSvg(COUNT)).toContain('>1,234<');
        expect(cardText(COUNT)).toContain('at least 1,234 times in 30 days');
        expect(cardText(COUNT)).toContain('1,234 of the 5,678 replies you typed. Best day: 17 March, 23 times.');
    });
    it('C-3 the same count gives the same bytes', () => {
        expect(renderCardSvg({ ...COUNT })).toBe(renderCardSvg(COUNT));
    });
    it('C-4 one time, not one times', () => {
        const one = { ...COUNT, goAheads: 1, bestDay: { date: '2026-03-17', count: 1 } };
        expect(cardText(one)).toContain('at least 1 time in 30 days');
        expect(cardText({ ...one, replies: 1 })).toContain('1 of the 1 reply you typed');
        expect(`${cardText(one)}${renderCardSvg(one)}`).not.toMatch(/\b1 times|>times in/);
    });
    it('C-5 the page has the strict policy and loads nothing from elsewhere', () => {
        const html = renderCardHtml(renderCardSvg(COUNT), 'x.png');
        expect(html).toContain("default-src 'none'");
        expect(html).toContain('a.download = "x.png"');
        expect(html).not.toMatch(/(?:src|href)="|url\(|@import/);
    });
    it('C-6 nothing counted: says the rule knows English only', () => {
        expect(cardText({ ...COUNT, goAheads: 0, bestDay: null })).toContain('English only');
        expect(cardText({ ...COUNT, goAheads: 0, replies: 0, bestDay: null })).toContain('No replies typed');
    });
});
