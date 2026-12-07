/** PC-1…PC-3: "Share my month" (LD-8): the card and its three lines, counts only. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { discoverAll } from '../src/locate';
import { labelSession } from '../src/read';
import { cardFigures, cardLeaks, periodCardText, renderPeriodCardSvg } from '../src/render/period-card';
import { groupDigits, shortCount } from '../src/render/wrapped-svg';
import { aggregateUsage } from '../src/usage/aggregate';
import { scanUsage, usageRefs } from '../src/usage/scan';
import { summarizeFile, type FileSummary, type UsageRef } from '../src/usage/summary';
import { FIXTURES, NOW_MS, makeTmpHome } from './helpers';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
function summary(assistant: UsageRef['assistant'], name: string, id: string, project?: string): FileSummary {
    const file = path.join(FIXTURES, name);
    const st = fs.statSync(file);
    return summarizeFile({ assistant, id, file, size: st.size, mtimeMs: st.mtimeMs, project });
}
const view = () => aggregateUsage([
    summary('claude', 'claude-tools.jsonl', 'claude:tools', 'tools-repo'),
    summary('codex', 'codex-rate-limits.jsonl', 'codex:limits'),
    summary('copilot', 'copilot-credits.jsonl', 'copilot:credits', 'demo-workspace'),
], { period: 30, now: NOW, offsetMin: 0 });

describe('renderPeriodCardSvg', () => {
    it('PC-1 a 30-day view: 1200 × 630; prompts, active days, streak, tokens per assistant, credits', () => {
        const u = view();
        const f = cardFigures(u);
        expect(f).toMatchObject({ period: 30, from: '2026-10-22', to: '2026-11-20', prompts: u.tiles.prompts, activeDays: 1, streak: 1, credits: 3.75 });
        const svg = renderPeriodCardSvg(f);
        expect(svg).toMatch(/^<svg [^>]*width="1200" height="630"/);
        expect(svg).toContain('>My AI coding month<');
        expect(svg).toContain('>22 Oct 2026 to 20 Nov 2026<');
        expect(svg).toContain(`>${groupDigits(u.tiles.prompts)}<`);
        expect(svg).toContain('>1 day<');
        for (const a of ['claude', 'codex'] as const) { expect(svg).toContain(`>${shortCount(u.byAssistant[a]?.total ?? -1)} tokens<`); }
        expect(svg).toContain(`>${shortCount(u.byAssistant.copilot?.total ?? -1)} tokens, 3.75 credits<`);
        expect(renderPeriodCardSvg(f)).toBe(svg);
    });

    it('PC-2 a card from a real temp home holds no home path, user name, project, title, model or file path', async () => {
        const h = makeTmpHome();
        const d = await discoverAll({ platform: 'linux', env: {}, home: h.home });
        const scan = await scanUsage(usageRefs(d), {});
        const byId = new Map(d.sessions.map((s) => [s.id, s]));
        const u = aggregateUsage(Object.values(scan.files), {
            period: 30, now: NOW_MS, titleOf: (id) => { const r = byId.get(id); return r ? labelSession(r).title : undefined; },
            workspaceFolders: [path.join(h.home, 'work')], home: h.home,
        });
        expect(u.tiles.prompts).toBeGreaterThan(0);
        const svg = renderPeriodCardSvg(cardFigures(u));
        const banned = [
            h.home, path.basename(h.home), os.userInfo().username, 'demo-repo', 'Parser tests', 'hash-a', '.config', '.claude', '.codex',
            ...u.models.map((m) => m.model), ...u.projects.map((p) => p.project), ...u.topChats.map((c) => c.title ?? c.id),
            ...u.topFiles.map((f) => f.path), ...u.topFilePaths,
        ];
        expect(u.models.length).toBeGreaterThan(0);
        expect(cardLeaks(svg, banned)).toEqual([]);
        for (const b of banned.filter((x) => x.length >= 3)) { expect(svg, b).not.toContain(b); }
        // The check itself finds a name that reaches the card.
        expect(cardLeaks(svg.replace('My AI coding month', 'My AI coding month demo-repo'), ['demo-repo', 'Parser tests'])).toEqual(['demo-repo']);
    });
});

describe('periodCardText', () => {
    it('PC-3 three lines with the card\'s figures', () => {
        const f = cardFigures(view());
        const lines = periodCardText(f).split('\n');
        expect(lines).toHaveLength(3);
        expect(lines[0]).toBe(`My AI coding month (22 Oct 2026 to 20 Nov 2026): ${groupDigits(f.prompts)} prompts, 1 active day, streak 1 day.`);
        expect(lines[1]).toBe(`Tokens: Copilot ${shortCount(f.tokens.copilot)} · Claude Code ${shortCount(f.tokens.claude)} · Codex ${shortCount(f.tokens.codex)}; Copilot credits 3.75.`);
        expect(lines[2]).toBe('Made with Axyome Lite · https://axyome.ai/?ref=card');
    });
});
