/**
 * The status line itself: "💬 42 · 1.2 M tok today · ctx 34% · Codex 37% (5-hour)".
 * Counts only: never a path, a title, a project or the text of a prompt.
 */
import { windowLabel } from '../usage/codex-limits';
import { liveCodexWindow, todayTotal, type StatusFigures } from '../usage/status-figures';
import { shortCount } from '../render/wrapped-svg';
import type { StatusInput } from './input';

export interface FormatOptions {
    /** The figures come from the cache because the scan ran out of time: adds "~". */
    stale?: boolean;
    /** ANSI colours on the percentages (only when the caller writes to a terminal). */
    color?: boolean;
}

/** The line when nothing could be read at all. */
export const EMPTY_LINE = '💬 –';

const paint = (pct: number, text: string, color: boolean | undefined): string => {
    if (!color) { return text; }
    const code = pct >= 80 ? 31 : pct >= 50 ? 33 : 32;
    return `\u001b[${code}m${text}\u001b[0m`;
};

/** Characters (code points, colours excluded) a line may take; a wider line drops the word "today". */
export const MAX_WIDTH = 56;

const width = (s: string): number => [...s.replace(/\u001b\[\d+m/g, '')].length;

export function formatStatusLine(f: StatusFigures, input: StatusInput, opts: FormatOptions = {}): string {
    const line = build(f, input, opts, ' today');
    return width(line) <= MAX_WIDTH ? line : build(f, input, opts, '');
}

/** The line before the first background refresh has ended: no count (never a false 0), the context %, "~". */
export function formatPendingLine(input: StatusInput, opts: Pick<FormatOptions, 'color'> = {}): string {
    return [`💬 – tok today`, ...ctxPart(input, opts)].join(' · ') + ' ~';
}

const ctxPart = (input: StatusInput, opts: Pick<FormatOptions, 'color'>): string[] => {
    if (input.contextPct === undefined) { return []; }
    const pct = Math.round(input.contextPct);
    return [`ctx ${paint(pct, `${pct}%`, opts.color)}`];
};

function build(f: StatusFigures, input: StatusInput, opts: FormatOptions, today: string): string {
    const parts = [`💬 ${todayTotal(f, 'prompts')} · ${shortCount(todayTotal(f, 'tokens'))} tok${today}`, ...ctxPart(input, opts)];
    const w = liveCodexWindow(f.codexLimits, f.now);
    if (w) {
        const pct = Math.round(w.usedPercent);
        parts.push(`Codex ${paint(pct, `${pct}%`, opts.color)} (${windowLabel(w.minutes)})`);
    }
    return parts.join(' · ') + (opts.stale ? ' ~' : '');
}
