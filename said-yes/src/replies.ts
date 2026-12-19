/**
 * The replies a person typed in Claude Code: the next typed message after a finished message of the AI (text, not a
 * tool call), in the main chat. Subagents, tool results, automatic messages, summaries, interruptions and messages
 * from other sessions are left out, and a reply copied into a resumed chat counts once.
 */
import { readLines } from '../../src/read/line-stream';

export interface Reply {
    /** When the person sent it (ISO time). */
    at: string;
    text: string;
    /** The AI message it answers. */
    ai: string;
}

type Rec = Record<string, unknown>;
interface LastMessage { text?: string; id?: string; uuid?: string; apiError?: boolean }

export interface ReplyState {
    last: LastMessage | null;
    /** AI message + reply, for copies in resumed chats; shared by all files. */
    seen: Set<string>;
    replies: Reply[];
}

export function newReplyState(seen: Set<string> = new Set()): ReplyState {
    return { last: null, seen, replies: [] };
}

const obj = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? v as Rec : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const blocks = (content: unknown): Rec[] => (Array.isArray(content) ? content.map(obj) : []);
const textOf = (b: readonly Rec[]): string => b.filter((x) => x.type === 'text').map((x) => str(x.text) ?? '').join('\n');

/** The typed text of a user record, or null when a person did not type it. */
function typedText(rec: Rec): string | null {
    if (rec.isSidechain || rec.isMeta || rec.isCompactSummary || rec.isVisibleInTranscriptOnly) { return null; }
    if (rec.toolUseResult !== undefined) { return null; }
    const content = obj(rec.message).content;
    const b = blocks(content);
    if (b.some((x) => x.type === 'tool_result')) { return null; }
    const kind = obj(rec.origin).kind;
    if (kind && kind !== 'human') { return null; }
    const text = (typeof content === 'string' ? content : textOf(b))
        .replace(/<(system-reminder|ide_[a-z_]+|local-command-[a-z]+)>[\s\S]*?<\/\1>/g, '').trim();
    if (!text) { return null; }
    if (/^<(task-notification|cross-session|teammate|command-name|command-message|bash-)/.test(text)) { return null; }
    if (/^\[Request interrupted/.test(text)) { return null; }
    if (/^Tool loaded\.?$/.test(text) || /^This session is being continued/.test(text)) { return null; }
    return text;
}

/** Fold one record of a chat file into the state. */
export function applyRecord(raw: unknown, state: ReplyState): void {
    const rec = obj(raw);
    if (rec.type === 'assistant') {
        if (rec.isSidechain) { return; }
        const msg = obj(rec.message);
        const b = blocks(msg.content);
        const text = textOf(b);
        if (b.some((x) => x.type === 'tool_use')) { state.last = {}; return; }
        if (!text) { return; }
        const id = str(msg.id);
        const before = state.last?.text && state.last.id === id ? `${state.last.text}\n` : '';
        state.last = { text: before + text, id, uuid: str(rec.uuid), apiError: Boolean(rec.isApiErrorMessage) };
        return;
    }
    if (rec.type !== 'user') { return; }
    const text = typedText(rec);
    if (text === null) { return; }
    const last = state.last;
    state.last = null;
    const at = str(rec.timestamp);
    if (!last?.text || last.apiError || !at) { return; }
    const key = `${last.uuid}|${text.slice(0, 80)}`;
    if (state.seen.has(key)) { return; }
    state.seen.add(key);
    state.replies.push({ at, text, ai: last.text });
}

export interface ReadResult { replies: Reply[]; unreadable: number }

/** Every typed reply of the given chat files. A damaged line is skipped; a file that cannot be read to the end is counted in `unreadable`. */
export async function readReplies(files: readonly string[], seen: Set<string> = new Set(), onFile?: (done: number) => void): Promise<ReadResult> {
    const replies: Reply[] = [];
    let unreadable = 0;
    for (const [i, file] of files.entries()) {
        const state = newReplyState(seen);
        try {
            await readLines(file, (line) => {
                // Most lines are tool results and progress records: skip them before parsing.
                if (!line.includes('"type":"assistant"') && !line.includes('"type":"user"')) { return; }
                let rec: unknown;
                try { rec = JSON.parse(line); } catch { return; }
                applyRecord(rec, state);
            });
        } catch { unreadable++; }
        for (const r of state.replies) { replies.push(r); }
        onFile?.(i + 1);
    }
    return { replies, unreadable };
}
