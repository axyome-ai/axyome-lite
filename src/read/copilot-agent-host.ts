/**
 * A Copilot agent-host chat (`<root>/<id>/events.jsonl`, #411) → Conversation.
 *
 * Record types read (shapes seen on macOS and Windows, 17 Dec 2026; the same as Axyome XM's agent-host reader):
 *   session.start          data.startTime
 *   user.message           data.content                 one user turn
 *   assistant.turn_start   data.interactionId, turnId    opens an assistant turn
 *   assistant.message      data.content                  text of the open turn (reasoning fields are not read)
 *   tool.execution_start   data.toolName                 a tool call of the open turn
 *   assistant.turn_end                                   closes the turn
 *   tool.execution_complete, session.usage_record        read only by the usage summary
 * Any other type (hooks, permissions, system messages, checkpoints, shutdown totals...) is skipped. A line that is not
 * JSON, or has no `type`, is counted as bad; nothing throws. The whole file is read (the largest seen is 0.7 MB);
 * above MAX_WHOLE_FILE_BYTES Lite refuses, as for Copilot `.json` files.
 */
import * as fs from 'fs';
import * as path from 'path';
import { LiteError, MAX_WHOLE_FILE_BYTES, type Conversation, type SessionRef, type Turn } from '../model';

export const AGENT_HOST_TYPES: ReadonlySet<string> = new Set([
    'session.start', 'user.message', 'assistant.turn_start', 'assistant.turn_end', 'assistant.message',
    'tool.execution_start', 'tool.execution_complete', 'session.usage_record',
]);

export interface AgentHostRecord {
    type: string;
    /** ISO time of the record, when it has one. */
    timestamp?: string;
    data: Record<string, unknown>;
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** One record per known line; unknown types are counted as skipped, unparseable lines as bad. */
export function parseAgentHostLines(text: string): { records: AgentHostRecord[]; bad: number; skipped: number } {
    const records: AgentHostRecord[] = [];
    let bad = 0;
    let skipped = 0;
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) { continue; }
        let j: unknown;
        try { j = JSON.parse(line); } catch { bad += 1; continue; }
        const o = obj(j);
        if (!isStr(o.type)) { bad += 1; continue; }
        if (!AGENT_HOST_TYPES.has(o.type)) { skipped += 1; continue; }
        records.push({ type: o.type, ...(isStr(o.timestamp) ? { timestamp: o.timestamp } : {}), data: obj(o.data) });
    }
    return { records, bad, skipped };
}

const iso = (ts: string | undefined): string | undefined => {
    if (!ts) { return undefined; }
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

/** The text of a user message on one line, at most `max` characters. */
export function oneLineTitle(s: string, max = 80): string {
    const t = s.replace(/\s+/g, ' ').trim();
    return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/**
 * User turns (one per `user.message`) and assistant turns (one per interactionId:turnId, its `assistant.message`
 * texts joined), in file order. A turn without its `turn_end` (a chat still running) is shown with the text so far.
 */
export function agentHostTurns(records: readonly AgentHostRecord[]): Turn[] {
    interface Open { turn: Turn; parts: string[]; tools: string[] }
    const out: (Turn | Open)[] = [];
    const open = new Map<string, Open>();
    const byTurnId = new Map<string, string>();
    const keyOf = (d: Record<string, unknown>): string => byTurnId.get(String(d.turnId)) ?? `${String(d.interactionId ?? '')}:${String(d.turnId)}`;
    const ensure = (key: string, at: string | undefined): Open => {
        let t = open.get(key);
        if (!t) {
            t = { turn: { role: 'assistant', text: '', ...(at ? { at } : {}) }, parts: [], tools: [] };
            open.set(key, t);
            out.push(t);
        }
        return t;
    };
    for (const r of records) {
        const d = r.data;
        const at = iso(r.timestamp);
        switch (r.type) {
            case 'user.message':
                if (typeof d.content === 'string' && d.content.trim()) { out.push({ role: 'user', text: d.content.trim(), ...(at ? { at } : {}) }); }
                break;
            case 'assistant.turn_start': {
                if (d.turnId === undefined || d.turnId === null) { break; }
                const key = `${String(d.interactionId ?? '')}:${String(d.turnId)}`;
                byTurnId.set(String(d.turnId), key);
                ensure(key, at);
                break;
            }
            case 'assistant.message': {
                if (d.turnId === undefined || d.turnId === null) { break; }
                const t = ensure(keyOf(d), at);
                if (isStr(d.content)) { t.parts.push(d.content); }
                break;
            }
            case 'tool.execution_start': {
                if (d.turnId === undefined || d.turnId === null) { break; }
                const t = ensure(keyOf(d), at);
                if (isStr(d.toolName)) { t.tools.push(d.toolName); }
                break;
            }
            case 'assistant.turn_end':
                if (d.turnId !== undefined && d.turnId !== null) { byTurnId.delete(String(d.turnId)); }
                break;
            default:
                break;
        }
    }
    const turns: Turn[] = [];
    for (const x of out) {
        if ('role' in x) { turns.push(x); continue; }
        const text = x.parts.join('\n').trim();
        const tools = [...new Set(x.tools)];
        if (!text && !tools.length) { continue; }
        turns.push({ ...x.turn, text, ...(tools.length ? { tools } : {}) });
    }
    return turns;
}

export function agentHostToConversation(records: readonly AgentHostRecord[], ref: Pick<SessionRef, 'id' | 'file' | 'project'>): Conversation {
    const turns = agentHostTurns(records);
    const start = records.find((r) => r.type === 'session.start');
    const firstPrompt = turns.find((t) => t.role === 'user')?.text;
    const startTime = start && isStr(start.data.startTime) ? start.data.startTime : start?.timestamp;
    return {
        assistant: 'copilot',
        id: ref.id,
        title: firstPrompt ? oneLineTitle(firstPrompt) : 'Copilot chat',
        ...(ref.project ? { project: ref.project } : {}),
        startedAt: iso(startTime) ?? turns[0]?.at,
        file: ref.file,
        turns,
    };
}

export async function readAgentHostConversation(
    ref: Pick<SessionRef, 'id' | 'file' | 'project'>,
    opts: { statSize?: (file: string) => number } = {},
): Promise<Conversation> {
    const size = (opts.statSize ?? ((f: string) => fs.statSync(f).size))(ref.file);
    if (size > MAX_WHOLE_FILE_BYTES) {
        throw new LiteError(
            `${path.basename(ref.file)} is ${(size / 1048576).toFixed(0)} MB, larger than 64 MB: too large for Axyome Lite to open. Axyome XM imports chats of any size.`,
            'too-large',
        );
    }
    let text: string;
    try { text = fs.readFileSync(ref.file, 'utf8'); } catch (e) {
        throw new LiteError(`${path.basename(ref.file)} is unreadable: ${(e as Error).message}`, 'unreadable');
    }
    return agentHostToConversation(parseAgentHostLines(text).records, ref);
}

/** The title from the first user message in the head of the file (complete lines only). */
export function peekAgentHost(head: string): { title?: string } {
    const lines = head.split(/\r?\n/);
    lines.pop();
    for (const line of lines) {
        if (!line.includes('"user.message"')) { continue; }
        const { records } = parseAgentHostLines(line);
        const c = records[0]?.type === 'user.message' ? records[0].data.content : undefined;
        if (typeof c === 'string' && c.trim()) { return { title: oneLineTitle(c) }; }
    }
    return {};
}
