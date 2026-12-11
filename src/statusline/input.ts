/**
 * The JSON that Claude Code writes to a status-line command's stdin. Every field may be absent or null, so each one is
 * read defensively; anything unexpected gives an empty result, never an error.
 */
export interface StatusInput {
    /** This session's context use, 0-100. */
    contextPct?: number;
    sessionId?: string;
    transcriptPath?: string;
}

const obj = (x: unknown): Record<string, unknown> | undefined =>
    (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : undefined);

export function parseStatusInput(text: string): StatusInput {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return {}; }
    const root = obj(parsed);
    if (!root) { return {}; }
    const out: StatusInput = {};
    const pct = obj(root.context_window)?.used_percentage;
    if (typeof pct === 'number' && Number.isFinite(pct)) { out.contextPct = Math.min(100, Math.max(0, pct)); }
    if (typeof root.session_id === 'string' && root.session_id) { out.sessionId = root.session_id; }
    if (typeof root.transcript_path === 'string' && root.transcript_path) { out.transcriptPath = root.transcript_path; }
    return out;
}
