/**
 * "My AI coding year" (Wrapped): yearly figures from file metadata, plus the year's tokens.
 *
 * A chat counts in the year, on the local day, of its last change (file mtime), as on the My chats page. Nothing
 * here reads a chat's text; the token figures come from the same reader as the 7-day line (stats/tokens.ts).
 * Ties (busiest month, busiest weekday) go to the earliest, so the same chats always give the same card.
 */
import { ASSISTANTS, LiteError, type Assistant, type SessionRef } from '../model';
import { localDate } from './collect';
import { sumRecentTokens, type RecentTokens } from './tokens';

export interface WrappedStats {
    year: number;
    perAssistant: Record<Assistant, number>;
    total: number;
    activeDays: number;
    longestStreak: number;
    /** 1-12, or null when no chat changed in the year. */
    busiestMonth: number | null;
    /** 0 (Sunday) - 6 (Saturday), or null. */
    busiestWeekday: number | null;
    /** Local YYYY-MM-DD of the first and last active day, or null. */
    firstDate: string | null;
    lastDate: string | null;
}

/** The earliest year a card can be made for. */
export const FIRST_YEAR = 2020;

export const RETENTION_NOTE = 'Claude Code removes chats after 30 days by default (cleanupPeriodDays), so older Claude Code chats are not counted.';

/** `--year`: four digits from FIRST_YEAR to the current local year; absent means the current year. */
export function parseYear(s: string | undefined, now: number): number {
    const current = new Date(now).getFullYear();
    if (s === undefined) { return current; }
    const y = /^\d{4}$/.test(s.trim()) ? Number(s.trim()) : NaN;
    if (!Number.isInteger(y) || y < FIRST_YEAR || y > current) {
        throw new LiteError(`wrapped: --year must be between ${FIRST_YEAR} and ${current}`, 'refused');
    }
    return y;
}

/** Whole days between two local YYYY-MM-DD dates (noon to noon, so a daylight-saving change cannot shift it). */
function dayNumber(date: string): number {
    const [y, m, d] = date.split('-').map(Number);
    return Math.round(new Date(y, m - 1, d, 12).getTime() / 86_400_000);
}

/** Index of the largest count; the earliest index wins a tie; null when every count is 0. */
function busiest(counts: readonly number[]): number | null {
    let best = -1;
    for (let i = 0; i < counts.length; i++) {
        if (counts[i] > 0 && (best === -1 || counts[i] > counts[best])) { best = i; }
    }
    return best === -1 ? null : best;
}

export function collectWrapped(refs: readonly SessionRef[], opts: { year: number }): WrappedStats {
    const perAssistant = Object.fromEntries(ASSISTANTS.map((a) => [a, 0])) as Record<Assistant, number>;
    const months = new Array<number>(12).fill(0);
    const weekdays = new Array<number>(7).fill(0);
    const days = new Set<string>();
    let total = 0;
    for (const r of refs) {
        const d = new Date(r.mtimeMs);
        if (d.getFullYear() !== opts.year) { continue; }
        perAssistant[r.assistant] += 1;
        total += 1;
        months[d.getMonth()] += 1;
        weekdays[d.getDay()] += 1;
        days.add(localDate(r.mtimeMs));
    }
    const sorted = [...days].sort();
    let longestStreak = 0;
    let run = 0;
    let prev: number | null = null;
    for (const date of sorted) {
        const n = dayNumber(date);
        run = prev !== null && n === prev + 1 ? run + 1 : 1;
        longestStreak = Math.max(longestStreak, run);
        prev = n;
    }
    const month = busiest(months);
    return {
        year: opts.year,
        perAssistant,
        total,
        activeDays: sorted.length,
        longestStreak,
        busiestMonth: month === null ? null : month + 1,
        busiestWeekday: busiest(weekdays),
        firstDate: sorted[0] ?? null,
        lastDate: sorted[sorted.length - 1] ?? null,
    };
}

/**
 * Claude Code and Codex tokens from 1 January of `year` to the end of the year, or to now when the year is not over.
 * Same reader, keys and rules as the 7-day line; Copilot is always null.
 */
export async function wrappedTokens(
    refs: readonly SessionRef[],
    opts: {
        year: number; now?: number; signal?: { aborted: boolean }; claudeSubagentFiles?: readonly { file: string; mtimeMs: number }[];
        /** Files read of the year's files (PB-10). */
        onProgress?: (done: number, total: number) => void;
    },
): Promise<RecentTokens> {
    const start = new Date(opts.year, 0, 1).getTime();
    const end = Math.min(opts.now ?? Date.now(), new Date(opts.year + 1, 0, 1).getTime());
    const hours = Math.max(0, (end - start) / 3_600_000);
    return sumRecentTokens(refs, { hours, now: end, signal: opts.signal, claudeSubagentFiles: opts.claudeSubagentFiles, onProgress: opts.onProgress });
}

/** True when there are Claude Code chats and none of them was last changed more than 31 days ago. */
export function claudeRetentionNote(refs: readonly SessionRef[], now: number): boolean {
    const claude = refs.filter((r) => r.assistant === 'claude');
    return claude.length > 0 && claude.every((r) => r.mtimeMs >= now - 31 * 86_400_000);
}
