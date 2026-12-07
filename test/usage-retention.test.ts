/** UR-1…UR-3 (Claude Code retention) and UL-1…UL-2 (Codex limits). */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import type { SessionRef } from '../src/model';
import { readRateLimits, windowLabel } from '../src/usage/codex-limits';
import { chatsAtRisk, readCleanupPeriod } from '../src/usage/retention';
import { tmpDir } from './helpers';

const DAY = 24 * 3600 * 1000;
const NOW = Date.parse('2026-11-20T12:00:00.000Z');

function home(settings?: string): string {
    const h = tmpDir('lite-ret-');
    if (settings !== undefined) {
        fs.mkdirSync(path.join(h, '.claude'), { recursive: true });
        fs.writeFileSync(path.join(h, '.claude', 'settings.json'), settings);
    }
    return h;
}

describe('readCleanupPeriod', () => {
    it('UR-1 no file; 365; invalid JSON; a string value', () => {
        expect(readCleanupPeriod(home())).toEqual({ days: 30, fromSetting: false });
        expect(readCleanupPeriod(home('{"cleanupPeriodDays": 365}'))).toEqual({ days: 365, fromSetting: true });
        expect(readCleanupPeriod(home('{ nope'))).toEqual({ days: 30, fromSetting: false, problem: 'could not read' });
        expect(readCleanupPeriod(home('{"cleanupPeriodDays": "20"}'))).toEqual({ days: 30, fromSetting: false, problem: 'could not read' });
    });

    it('UR-3 only reads, and only under ~/.claude', () => {
        const h = home('{"cleanupPeriodDays": 45}');
        const touched: string[] = [];
        const r = readCleanupPeriod(h, (f) => { touched.push(`read ${f}`); return fs.readFileSync(f, 'utf8'); }, (f) => { touched.push(`exists ${f}`); return fs.existsSync(f); });
        expect(r.days).toBe(45);
        expect(touched).toEqual([`exists ${path.join(h, '.claude', 'settings.json')}`, `read ${path.join(h, '.claude', 'settings.json')}`]);
        const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'usage', 'retention.ts'), 'utf8');
        expect(src).not.toMatch(/writeFile|appendFile|renameSync|unlink|mkdir/);
    });
});

describe('chatsAtRisk', () => {
    it('UR-2 changed 20, 24, 29 and 40 days ago, period 30: 24 and 29 are due within 7 days; 40 is past the age', () => {
        const ref = (days: number): SessionRef => ({ assistant: 'claude', id: `claude:${days}`, file: `/x/${days}.jsonl`, size: 1, mtimeMs: NOW - days * DAY });
        const r = chatsAtRisk([ref(20), ref(24), ref(29), ref(40), { ...ref(29), assistant: 'codex', id: 'codex:29' }], 30, NOW);
        expect(r.soon.map((x) => x.id)).toEqual(['claude:29', 'claude:24']);
        expect(r.past.map((x) => x.id)).toEqual(['claude:40']);
    });
});

describe('Codex limits', () => {
    it('UL-1 no rate_limits, a malformed one, a valid one', () => {
        expect(readRateLimits(JSON.stringify({ timestamp: '2026-11-20T08:00:00Z', type: 'event_msg', payload: { type: 'token_count' } }))).toBeUndefined();
        expect(readRateLimits('{"timestamp":"2026-11-20T08:00:00Z","payload":{"rate_limits":{"primary":{"used_percent":')).toBeUndefined();
        const ok = readRateLimits(JSON.stringify({ timestamp: '2026-11-20T08:00:00Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { plan_type: 'free', primary: { used_percent: 3, window_minutes: 43200, resets_at: 1797876470 }, secondary: null } } }));
        expect(ok).toEqual({ at: '2026-11-20T08:00:00.000Z', plan: 'free', windows: [{ minutes: 43200, usedPercent: 3, resetsAt: new Date(1797876470 * 1000).toISOString() }] });
    });

    it('UL-2 window labels', () => {
        expect([300, 10_080, 43_200, 90].map(windowLabel)).toEqual(['5-hour', 'weekly', '30-day', '90-minute']);
    });
});
