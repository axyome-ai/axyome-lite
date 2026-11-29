/**
 * The messages between the Chats panel and its webview. Shared by both sides: no vscode import, no DOM.
 * The webview names chats by id only, never by path; the host checks every id against its own list.
 */
import type { Assistant } from '../model';
import type { TokenTotals } from '../stats/tokens';

export type Tab = 'chats' | 'stats' | 'where';
export const TABS: readonly Tab[] = ['chats', 'stats', 'where'];
export const STATS_DAYS: readonly number[] = [7, 30, 90];

export interface SessionRow {
    id: string;
    assistant: Assistant;
    project?: string;
    title?: string;
    mtimeMs: number;
    size: number;
}

export interface Boot {
    tab: Tab;
    sessions: SessionRow[];
    days: number;
    redact: boolean;
    /** A chat to open once the page is ready. */
    openId?: string;
}

export interface ChatTurn { role: 'user' | 'assistant'; text: string; at?: string; tools?: string[] }

export interface ChatPage {
    type: 'chat';
    id: string;
    title: string;
    assistant: Assistant;
    project?: string;
    startedAt?: string;
    size: number;
    turns: ChatTurn[];
    from: number;
    more: boolean;
    total: number;
}

export interface StatsData {
    days: number;
    perAssistant: Record<Assistant, number>;
    storage: Record<Assistant, number>;
    perDayByAssistant: { date: string; copilot: number; claude: number; codex: number }[];
    largest: { id: string; assistant: Assistant; size: number; title?: string }[];
    tokens: { claude: TokenTotals | null; codex: TokenTotals | null } | 'counting';
}

export type HostMessage =
    | ChatPage
    | { type: 'titles'; titles: Record<string, string>; projects: Record<string, string> }
    | { type: 'chatError'; id: string; message: string }
    | { type: 'stats'; stats: StatsData }
    | { type: 'where'; markdown: string }
    | { type: 'sessions'; sessions: SessionRow[] }
    | { type: 'show'; tab: Tab; openId?: string };

export type WebviewMessage =
    | { command: 'ready'; restoredId?: string }
    | { command: 'open'; id: string; fromTurn: number }
    | { command: 'export' | 'copy' | 'source' | 'preview'; id: string }
    | { command: 'copyCode'; id: string; turn: number; block: number }
    | { command: 'openLink'; url: string }
    | { command: 'stats'; days: number }
    | { command: 'where' | 'refresh' | 'xm' | 'wrapped' };

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 4096;
const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e7;

/** The message as a known shape, or undefined. Unknown commands, extra path fields and bad numbers are rejected. */
export function toWebviewMessage(m: unknown): WebviewMessage | undefined {
    if (typeof m !== 'object' || m === null) { return undefined; }
    const o = m as Record<string, unknown>;
    if ('file' in o || 'path' in o) { return undefined; }
    switch (o.command) {
        case 'ready': return { command: 'ready', restoredId: isStr(o.restoredId) ? o.restoredId : undefined };
        case 'open': return isStr(o.id) ? { command: 'open', id: o.id, fromTurn: isIndex(o.fromTurn) ? o.fromTurn : 0 } : undefined;
        case 'export': case 'copy': case 'source': case 'preview':
            return isStr(o.id) ? { command: o.command, id: o.id } : undefined;
        case 'copyCode': return isStr(o.id) && isIndex(o.turn) && isIndex(o.block) ? { command: 'copyCode', id: o.id, turn: o.turn, block: o.block } : undefined;
        case 'openLink': return isStr(o.url) ? { command: 'openLink', url: o.url } : undefined;
        case 'stats': return typeof o.days === 'number' && STATS_DAYS.includes(o.days) ? { command: 'stats', days: o.days } : undefined;
        case 'where': case 'refresh': case 'xm': case 'wrapped': return { command: o.command };
        default: return undefined;
    }
}
