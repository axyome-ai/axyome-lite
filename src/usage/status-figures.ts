/**
 * Today's figures for a one-line summary, shared by the VS Code status-bar item and the `statusline` command.
 * Pure functions with no `vscode` import, so the command-line tool can use them.
 */
import { ASSISTANTS, type Assistant } from '../model';
import { aggregateUsage, type DayFigures } from './aggregate';
import type { CodexLimits } from './codex-limits';
import type { FileSummary } from './summary';

export interface StatusFigures {
    todayBy: Record<Assistant, DayFigures>;
    codexLimits?: CodexLimits;
    now: number;
}

/** The figures of today, from the scan's summaries. */
export function statusFigures(files: readonly FileSummary[], now: number, offsetMin?: number): StatusFigures {
    const d = aggregateUsage(files, { period: 'today', now, offsetMin });
    return { todayBy: d.home.todayBy, ...(d.codexLimits ? { codexLimits: d.codexLimits } : {}), now };
}

/** Today's prompts or tokens across the three assistants. */
export const todayTotal = (f: StatusFigures, k: 'prompts' | 'tokens'): number => ASSISTANTS.reduce((n, a) => n + f.todayBy[a][k], 0);

/** The highest Codex window that has not reset yet. */
export function liveCodexWindow(l: CodexLimits | undefined, now: number): { minutes: number; usedPercent: number; resetsAt: string } | undefined {
    if (!l) { return undefined; }
    const live = l.windows.filter((w) => Date.parse(w.resetsAt) > now);
    return live.sort((a, b) => b.usedPercent - a.usedPercent)[0];
}
