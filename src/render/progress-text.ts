/**
 * The words of every progress bar (PB-1): the dashboard, the status bar and the command line say the
 * same thing. Pure: no DOM, no Node API, so the page bundle can import it.
 */

export interface ProgressState {
    done: number;
    total: number;
    /** Items served from the cache: counted in `done`, but not used for the time left (they cost nothing). */
    fromCache?: number;
    /** Time since the step started; the time left is shown only after 3 s and 5 % done. */
    elapsedMs?: number;
    /** What is counted: "chats" by default. */
    noun?: string;
    /** What is done to it: "Reading" by default. */
    verb?: string;
}

const MIN_ELAPSED_MS = 3000;
const MIN_FRACTION = 0.05;

const fmt = (x: number): string => Math.round(x).toLocaleString('en-US');

/** The whole-percent done, 0-100; 0 when the total is not known. */
export function progressPercent(s: Pick<ProgressState, 'done' | 'total'>): number {
    if (!(s.total > 0)) { return 0; }
    return Math.max(0, Math.min(100, Math.floor((100 * s.done) / s.total)));
}

/** "less than a minute left", "about 3 min left", or undefined while too early to say. */
export function timeLeftText(s: ProgressState): string | undefined {
    const elapsed = s.elapsedMs ?? 0;
    if (!(s.total > 0) || s.done >= s.total || elapsed < MIN_ELAPSED_MS || s.done / s.total < MIN_FRACTION) { return undefined; }
    const work = s.done - (s.fromCache ?? 0);
    if (work <= 0) { return undefined; }
    const leftMs = (elapsed / work) * (s.total - s.done);
    if (leftMs < 60_000) { return 'less than a minute left'; }
    return `about ${Math.round(leftMs / 60_000)} min left`;
}

/**
 * "Reading 312 of 1,231 chats (640 from cache) · 25 % · about 2 min left". With no known total: "Looking for
 * chats…". At the end: the empty string (the bar goes away).
 */
export function progressText(s: ProgressState): string {
    const noun = s.noun ?? 'chats';
    if (!(s.total > 0)) { return `Looking for ${noun}…`; }
    if (s.done >= s.total) { return ''; }
    const cache = s.fromCache ? ` (${fmt(s.fromCache)} from cache)` : '';
    const left = timeLeftText(s);
    return `${s.verb ?? 'Reading'} ${fmt(s.done)} of ${fmt(s.total)} ${noun}${cache} · ${progressPercent(s)} %${left ? ` · ${left}` : ''}`;
}

/** The command line's bar (PB-11): "[#######-------------] 312/1,231 chats - about 1 min left". ASCII only. */
export function cliProgressBar(s: ProgressState, width = 20): string {
    const noun = s.noun ?? 'chats';
    if (!(s.total > 0)) { return `[${'-'.repeat(width)}] looking for ${noun}...`; }
    const filled = Math.max(0, Math.min(width, Math.round((width * s.done) / s.total)));
    const left = timeLeftText(s);
    return `[${'#'.repeat(filled)}${'-'.repeat(width - filled)}] ${fmt(s.done)}/${fmt(s.total)} ${noun}${left ? ` - ${left}` : ''}`;
}
