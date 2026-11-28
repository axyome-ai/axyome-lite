/** R-1…R-7: the "My AI coding year" card (SVG) and the page that saves it as a PNG. */
import { describe, expect, it } from 'vitest';
import type { RecentTokens } from '../src/stats/tokens';
import type { WrappedStats } from '../src/stats/wrapped';
import { collectWrapped } from '../src/stats/wrapped';
import { renderWrappedHtml } from '../src/render/wrapped-html';
import { escapeXml, renderWrappedSvg, wrappedSummaryText } from '../src/render/wrapped-svg';

const stats = (over: Partial<WrappedStats> = {}): WrappedStats => ({
    year: 2026, perAssistant: { copilot: 120, claude: 1234, codex: 7 }, total: 1361, activeDays: 201, longestStreak: 14,
    busiestMonth: 3, busiestWeekday: 2, firstDate: '2026-01-02', lastDate: '2026-11-27', ...over,
});
const totals = (total: number) => ({ input: total / 2, output: total / 4, cacheRead: total / 8, cacheWrite: total / 8, total, records: 3 });
const tokens = (over: Partial<RecentTokens> = {}): RecentTokens => ({ hours: 7000, claude: totals(12_345_678), codex: totals(1_100_000), copilot: null, filesRead: 9, ...over });

describe('wrapped card', () => {
    it('R-1 the card shows the year, the total, each count and the figures, at 1200x630', () => {
        const svg = renderWrappedSvg(stats(), tokens());
        expect(svg).toContain('width="1200"');
        expect(svg).toContain('height="630"');
        for (const s of ['2026', '1,361 chats', 'Copilot 120', 'Claude Code 1,234', 'Codex 7', '201', '14 days', 'March', 'Tuesday',
            'Tokens: Claude Code 12.3 M · Codex 1.1 M', 'Made with Axyome Lite', 'axyome.ai']) {
            expect(svg, s).toContain(s);
        }
    });

    it('R-2 paths, titles and project names in the refs never reach the card or the summary', () => {
        const refs = [
            { assistant: 'claude' as const, id: 'claude:1', file: 'C:\\Users\\secretname\\proj-x\\a.jsonl', project: 'proj-x', title: 'ACME merger', size: 1, mtimeMs: new Date(2026, 4, 1).getTime() },
            { assistant: 'codex' as const, id: 'codex:2', file: '/Users/secretname/.codex/sessions/r.jsonl', project: 'proj-x', title: 'ACME merger plan', size: 1, mtimeMs: new Date(2026, 4, 2).getTime() },
            { assistant: 'copilot' as const, id: 'copilot:3', file: '/home/secretname/.config/Code/x.json', project: 'proj-x', size: 1, mtimeMs: new Date(2026, 4, 3).getTime() },
        ];
        const s = collectWrapped(refs, { year: 2026 });
        expect(s.total).toBe(3);
        for (const out of [renderWrappedSvg(s, tokens()), wrappedSummaryText(s, tokens())]) {
            for (const bad of ['secretname', 'proj-x', 'ACME', '\\', '/Users/', '/home/', '.jsonl']) { expect(out, bad).not.toContain(bad); }
        }
    });

    it('R-3 escapeXml escapes the five XML characters', () => {
        expect(escapeXml(`a&b<c>"'`)).toBe('a&amp;b&lt;c&gt;&quot;&apos;');
        expect(escapeXml('plain')).toBe('plain');
    });

    it('R-4 Copilot-only: no token text at all, and Copilot is never paired with tokens', () => {
        const s = stats({ perAssistant: { copilot: 40, claude: 0, codex: 0 }, total: 40 });
        const svg = renderWrappedSvg(s, tokens({ claude: null, codex: null }));
        expect(svg).not.toMatch(/token/i);
        expect(svg).not.toMatch(/Copilot[^<]{0,40}token/i);
        // Token figures of an assistant with no chat in the year are not shown either.
        expect(renderWrappedSvg(s, tokens())).not.toMatch(/token/i);
        expect(wrappedSummaryText(s, tokens())).not.toMatch(/token/i);
    });

    it('R-5 the page: strict CSP, no request, no remote address, a Save PNG button', () => {
        const html = renderWrappedHtml(renderWrappedSvg(stats(), tokens()), 2026);
        expect(html).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*">/);
        // The only URL is the SVG namespace, which an SVG file must declare.
        const urls = html.match(/https?:\/\/[^\s"'<)]+/g) ?? [];
        expect(urls.filter((u) => u !== 'http://www.w3.org/2000/svg')).toEqual([]);
        expect(html).not.toMatch(/\bfetch\(|XMLHttpRequest|navigator\.sendBeacon|<link\b|\bsrc="http/);
        expect(html).toContain('>Save PNG</button>');
        expect(html).toContain('axyome-wrapped-2026.png');
    });

    it('R-6 the same input gives byte-equal output', () => {
        expect(renderWrappedSvg(stats(), tokens())).toBe(renderWrappedSvg(stats(), tokens()));
        expect(renderWrappedHtml('<svg/>', 2026)).toBe(renderWrappedHtml('<svg/>', 2026));
    });

    it('R-7 only assistants with at least one chat are listed', () => {
        const svg = renderWrappedSvg(stats({ perAssistant: { copilot: 0, claude: 9, codex: 2 }, total: 11 }), tokens());
        expect(svg).not.toContain('Copilot');
        expect(svg).toContain('Claude Code 9');
        expect(svg).toContain('Codex 2');
        const summary = wrappedSummaryText(stats({ perAssistant: { copilot: 0, claude: 9, codex: 2 }, total: 11 }), tokens());
        expect(summary).not.toContain('Copilot');
        expect(summary.trim().split('\n').pop()).toBe('Made with Axyome Lite · https://axyome.ai/?ref=wrapped');
    });
});
