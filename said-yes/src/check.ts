/**
 * `said-yes check`: is the rule right about this person's replies? They judge up to 50 of their own replies, half
 * counted by the rule and half not, mixed, without seeing what the rule said. The result is three numbers.
 */
import type { Reply } from './replies';
import { isGoAhead } from './rule';

export const PER_SIDE = 25;
export const MIN_PER_SIDE = 10;

export interface SampleRow { reply: Reply; counted: boolean }
export interface CheckScore {
    rows: number; agreed: number;
    counted: number; countedRight: number;
    leftOut: number; leftOutRight: number;
}

/** Small seeded random generator (mulberry32), so the same replies always give the same sample. */
function random(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffled<T>(items: readonly T[], next: () => number): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

/** Up to 25 counted and 25 left-out replies, mixed; null when either side has fewer than 10. */
export function drawSample(replies: readonly Reply[], seed: number): SampleRow[] | null {
    const rows = replies.map((reply): SampleRow => ({ reply, counted: isGoAhead(reply.text) }));
    const yes = rows.filter((r) => r.counted);
    const no = rows.filter((r) => !r.counted);
    if (yes.length < MIN_PER_SIDE || no.length < MIN_PER_SIDE) { return null; }
    const next = random(seed);
    return shuffled([...shuffled(yes, next).slice(0, PER_SIDE), ...shuffled(no, next).slice(0, PER_SIDE)], next);
}

/** `answers[i]`: the person says row i does nothing but tell the AI to go ahead. */
export function scoreCheck(rows: readonly SampleRow[], answers: readonly boolean[]): CheckScore {
    const s: CheckScore = { rows: rows.length, agreed: 0, counted: 0, countedRight: 0, leftOut: 0, leftOutRight: 0 };
    rows.forEach((r, i) => {
        const right = r.counted === answers[i];
        if (right) { s.agreed++; }
        if (r.counted) { s.counted++; if (right) { s.countedRight++; } } else { s.leftOut++; if (right) { s.leftOutRight++; } }
    });
    return s;
}

/** The one line a tester sends: numbers and the version, no text. */
export function checkLine(s: CheckScore, version: string): string {
    return `said-yes check ${version}: agreed ${s.agreed} of ${s.rows}, counted right ${s.countedRight} of ${s.counted}, left out right ${s.leftOutRight} of ${s.leftOut}`;
}
