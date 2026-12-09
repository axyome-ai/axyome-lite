/**
 * The messages between the dashboard panel and its webview. Shared by both sides: no vscode import, no DOM.
 * The webview names chats by id only, never by path; the host checks every id against its own list.
 */
import { ASSISTANTS, type Assistant } from '../model';
import type { Period, UsageData } from '../usage/aggregate';

/** The dashboard's tabs (LD-1), in tab-bar order. */
export type Tab = 'home' | 'chats' | 'activity' | 'ai' | 'projects' | 'limits' | 'where';
export const TABS: readonly Tab[] = ['home', 'chats', 'activity', 'ai', 'projects', 'limits', 'where'];
export const TAB_LABEL: Record<Tab, string> = { home: 'Home', chats: 'Chats', activity: 'Activity', ai: 'AI', projects: 'Projects', limits: 'Limits', where: 'Where' };

/** A tab from a saved state or a command: 0.3.0's `stats` (the Usage tab) is now `ai`; anything unknown is `home`. */
export function tabOf(v: unknown): Tab {
    if (v === 'stats') { return 'ai'; }
    return TABS.includes(v as Tab) ? v as Tab : 'home';
}
export const STATS_DAYS: readonly number[] = [7, 30, 90];
export const USAGE_PERIODS: readonly Period[] = ['today', 7, 30, 90, 'all'];

/** `axyomeLite.dashboard.days` → a period: 0 today, 7, 30, 90, -1 all (anything else: 30). */
export function periodOfSetting(days: number): Period {
    if (days === 0) { return 'today'; }
    if (days === -1) { return 'all'; }
    return days === 7 || days === 90 ? days : 30;
}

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
    /** Lite's version, for the footer (VR-1); absent from an older host. */
    version?: string;
    /** Axyome XM is installed: its links say "Open Axyome XM" (F-3). */
    xmInstalled?: boolean;
    /** The first page ever built: Home shows the welcome card once (UX-3). */
    welcome?: boolean;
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
}

/**
 * The dashboard's data: the period's figures plus what the host knows about the cache and retention.
 * `topFilePaths` (absolute paths) stays in the host: the page gets `topFiles` (shown text) and asks by index.
 */
export interface UsageView extends Omit<UsageData, 'topFilePaths'> {
    updatedAt: number;
    cacheBytes: number | null;
    cacheNote?: 'rebuilt' | 'upgraded' | 'not-cached' | 'off';
    /** The projects the header's project select offers (all chats in the cache, not only the period's). */
    projectNames?: string[];
    /** Claude Code retention (U-9); absent when Claude Code is not selected. */
    retention?: { days: number; fromSetting: boolean; problem?: string; soon: number; past: number };
}

export type HostMessage =
    | ChatPage
    /** `done`/`total`: titles read so far, for the list's bar (PB-5). */
    | { type: 'titles'; titles: Record<string, string>; projects: Record<string, string>; done: number; total: number }
    | { type: 'chatError'; id: string; message: string }
    | { type: 'stats'; stats: StatsData }
    | { type: 'where'; markdown: string }
    | { type: 'sessions'; sessions: SessionRow[] }
    | { type: 'show'; tab: Tab; openId?: string; filter?: string }
    /** `elapsedMs`: since the scan started, for the time left (PB-2). */
    | { type: 'usageProgress'; done: number; total: number; fromCache: number; elapsedMs?: number }
    /** The store listing (Refresh) is running (PB-7). */
    | { type: 'busy'; what: 'listing'; on: boolean }
    | { type: 'usage'; usage: UsageView; partial: boolean }
    | { type: 'exported'; count: number; folder: string }
    | { type: 'saved'; what: 'card' | 'report'; files: number };

export type WebviewMessage =
    | { command: 'ready'; restoredId?: string }
    | { command: 'open'; id: string; fromTurn: number }
    | { command: 'export' | 'copy' | 'source' | 'preview'; id: string }
    | { command: 'copyCode'; id: string; turn: number; block: number }
    | { command: 'openLink'; url: string }
    | { command: 'stats'; days: number }
    | { command: 'usage'; period: Period; assistants?: Assistant[]; project?: string; rebuild?: boolean }
    | { command: 'saveCard'; svg: string; png: string }
    | { command: 'exportReport'; includeProjects: boolean }
    | { command: 'openFile'; index: number }
    | { command: 'filterProject'; project: string }
    | { command: 'openChat'; id: string }
    | { command: 'where' | 'refresh' | 'xm' | 'wrapped' | 'exportAtRisk' | 'copyCardText' | 'welcomeDone' };

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 4096;
const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e7;
/** The card's SVG (about 4 KB) and its PNG as a data URL (2400 × 1260, well under 4 MB). */
export const MAX_CARD_SVG = 200_000;
export const MAX_CARD_PNG = 8_000_000;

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
        case 'usage': {
            if (!USAGE_PERIODS.includes(o.period as Period)) { return undefined; }
            let assistants: Assistant[] | undefined;
            if (o.assistants !== undefined) {
                if (!Array.isArray(o.assistants) || o.assistants.length > 3 || !o.assistants.every((a) => ASSISTANTS.includes(a as Assistant))) { return undefined; }
                assistants = o.assistants as Assistant[];
            }
            if (o.rebuild !== undefined && typeof o.rebuild !== 'boolean') { return undefined; }
            if (o.project !== undefined && !(isStr(o.project) && o.project.length <= 512)) { return undefined; }
            return { command: 'usage', period: o.period as Period, ...(assistants ? { assistants } : {}), ...(o.project !== undefined ? { project: o.project as string } : {}), ...(o.rebuild === true ? { rebuild: true } : {}) };
        }
        case 'saveCard': {
            const ok = typeof o.svg === 'string' && o.svg.startsWith('<svg') && o.svg.length <= MAX_CARD_SVG
                && typeof o.png === 'string' && o.png.startsWith('data:image/png;base64,') && o.png.length <= MAX_CARD_PNG;
            return ok ? { command: 'saveCard', svg: o.svg as string, png: o.png as string } : undefined;
        }
        case 'exportReport': return typeof o.includeProjects === 'boolean' ? { command: 'exportReport', includeProjects: o.includeProjects } : undefined;
        case 'openFile': return isIndex(o.index) ? { command: 'openFile', index: o.index } : undefined;
        case 'filterProject': return isStr(o.project) ? { command: 'filterProject', project: o.project } : undefined;
        case 'openChat': return isStr(o.id) ? { command: 'openChat', id: o.id } : undefined;
        case 'where': case 'refresh': case 'xm': case 'wrapped': case 'exportAtRisk': case 'copyCardText': case 'welcomeDone': return { command: o.command };
        default: return undefined;
    }
}
