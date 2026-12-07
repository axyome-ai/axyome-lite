/**
 * Codex usage limits, read by Lite itself: the vendored redaction drops `rate_limits` (codex-redact.ts) and is generated
 * code, so it is not changed. A token_count event carries `payload.rate_limits`:
 *   { plan_type, primary: { used_percent, window_minutes, resets_at (epoch s) }, secondary: … | null, … }
 * Measured 5 Dec (V-UD5): 14 of 16 rollouts carry it; plan 'free', one window of 43,200 minutes.
 * Any window length is accepted; only numbers and the plan name are kept.
 */
export interface CodexWindow { minutes: number; usedPercent: number; resetsAt: string }
export interface CodexLimits { at: string; plan?: string; windows: CodexWindow[] }

const obj = (v: unknown): Record<string, unknown> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function epochIso(v: unknown): string | undefined {
    const n = num(v);
    if (n !== undefined) { const d = new Date(n < 1e12 ? n * 1000 : n); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); }
    if (typeof v === 'string' && v) { const d = new Date(v); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); }
    return undefined;
}

/** The limits on one rollout line, or undefined when it has none (or is malformed). */
export function readRateLimits(line: string): CodexLimits | undefined {
    if (!line.includes('"rate_limits"')) { return undefined; }
    let rec: unknown;
    try { rec = JSON.parse(line); } catch { return undefined; }
    const r = obj(rec);
    const lim = obj(obj(r?.payload)?.rate_limits);
    if (!r || !lim) { return undefined; }
    const at = epochIso(r.timestamp);
    if (!at) { return undefined; }
    const windows: CodexWindow[] = [];
    for (const key of ['primary', 'secondary']) {
        const w = obj(lim[key]);
        const minutes = num(w?.window_minutes);
        const usedPercent = num(w?.used_percent);
        const resetsAt = epochIso(w?.resets_at);
        if (minutes === undefined || usedPercent === undefined || !resetsAt) { continue; }
        windows.push({ minutes, usedPercent, resetsAt });
    }
    if (!windows.length) { return undefined; }
    const plan = typeof lim.plan_type === 'string' && /^[\w -]{1,40}$/.test(lim.plan_type) ? lim.plan_type : undefined;
    return { at, ...(plan ? { plan } : {}), windows };
}

/** The newest limits among a rollout's lines. */
export function latestRateLimits(lines: Iterable<string>): CodexLimits | undefined {
    let best: CodexLimits | undefined;
    for (const l of lines) {
        const x = readRateLimits(l);
        if (x && (!best || x.at >= best.at)) { best = x; }
    }
    return best;
}

/** "5-hour", "weekly", "30-day", else "N-minute" (V-UD5). */
export function windowLabel(minutes: number): string {
    if (minutes === 300) { return '5-hour'; }
    if (minutes === 10_080) { return 'weekly'; }
    if (minutes === 43_200) { return '30-day'; }
    if (minutes % 1440 === 0) { return `${minutes / 1440}-day`; }
    if (minutes % 60 === 0) { return `${minutes / 60}-hour`; }
    return `${minutes}-minute`;
}
