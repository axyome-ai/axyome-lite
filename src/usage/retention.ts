/**
 * Claude Code deletes transcripts of sessions not used for `cleanupPeriodDays` (default 30) in a background sweep
 * (Claude Code settings reference, read 5 Dec, V-UD6). The docs say "a session you haven't used"; Lite can only see
 * when each file last changed, so the card says "last changed". Lite reads the setting and never writes it.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { SessionRef } from '../model';

export const DEFAULT_CLEANUP_DAYS = 30;
const DAY = 24 * 3600 * 1000;

export interface CleanupPeriod { days: number; fromSetting: boolean; problem?: 'could not read' }

/** `cleanupPeriodDays` from `~/.claude/settings.json`; the default 30 when it is absent or unreadable. */
export function readCleanupPeriod(home: string, read: (file: string) => string = (f) => fs.readFileSync(f, 'utf8'), exists: (file: string) => boolean = fs.existsSync): CleanupPeriod {
    const file = path.join(home, '.claude', 'settings.json');
    if (!exists(file)) { return { days: DEFAULT_CLEANUP_DAYS, fromSetting: false }; }
    let parsed: unknown;
    try { parsed = JSON.parse(read(file)); } catch { return { days: DEFAULT_CLEANUP_DAYS, fromSetting: false, problem: 'could not read' }; }
    const v = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).cleanupPeriodDays : undefined;
    if (v === undefined) { return { days: DEFAULT_CLEANUP_DAYS, fromSetting: false }; }
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) { return { days: DEFAULT_CLEANUP_DAYS, fromSetting: false, problem: 'could not read' }; }
    return { days: v, fromSetting: true };
}

export interface AtRisk {
    /** Chats that reach the age within the next `withinDays` days. */
    soon: SessionRef[];
    /** Chats already past the age (the next sweep may delete them). */
    past: SessionRef[];
}

/** Claude Code chats by the age of their last change, against the cleanup period. */
export function chatsAtRisk(refs: readonly SessionRef[], days: number, now: number, withinDays = 7): AtRisk {
    const soon: SessionRef[] = [];
    const past: SessionRef[] = [];
    for (const r of refs) {
        if (r.assistant !== 'claude') { continue; }
        const age = (now - r.mtimeMs) / DAY;
        if (age > days) { past.push(r); } else if (age > days - withinDays) { soon.push(r); }
    }
    const byAge = (a: SessionRef, b: SessionRef): number => a.mtimeMs - b.mtimeMs;
    return { soon: soon.sort(byAge), past: past.sort(byAge) };
}
