/**
 * Files touched by AI (LD-6): which files each assistant edited, as counts per path. Never patch text, never content.
 *
 * Where each assistant records an edit (measured on real chat files, 6 Dec 2026):
 *   Claude Code  `tool_use` blocks named Edit, Write, MultiEdit or NotebookEdit: `input.file_path` (`notebook_path`).
 *                One count per tool_use id.
 *   Codex        V-LD2: `event_msg` → `item_completed` → item `FileChange`, `changes` keyed by path. Older rollouts only
 *                hold the patch (`*** Update File:` / `*** Add File:` / `*** Delete File:` lines in the tool input).
 *                Both forms can describe the same edit, so a rollout with any FileChange item is read from those only.
 *   Copilot      V-LD1: response parts `{kind: 'textEditGroup', uri: {fsPath, path, scheme}}` (97 % of the chat files
 *                with an edit). One count per request and path; streamed repeats in one request count once.
 */
import * as path from 'path';

/** UTC hour `YYYY-MM-DDTHH` of an ISO time (the same rule as summary.ts `hourOf`, kept here to avoid an import cycle). */
function hourOf(ts: string | undefined): string | undefined {
    if (!ts) { return undefined; }
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 13);
}

export const CLAUDE_EDIT_TOOLS: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
/** How many files the dashboard and the CLI list. */
export const TOP_FILES = 20;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** One spelling per file: a Windows drive letter is upper case (Copilot writes `c:\…`, Claude Code `C:\…`). */
export function normalizeEditPath(p: string): string {
    const s = p.trim();
    return /^[a-z]:[\\/]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
}

/** The key of `FileSummary.edits`: the UTC hour of the edit and the path, like tools. */
export const editKey = (hour: string, file: string): string => `${hour}|${file}`;
export function splitEditKey(key: string): { hour: string; file: string } {
    const i = key.indexOf('|');
    return { hour: key.slice(0, i), file: key.slice(i + 1) };
}

/** Claude Code: tool_use id → edited path, for one parsed record. */
export function editedPathsClaude(rec: unknown): Map<string, string> {
    const out = new Map<string, string>();
    const r = obj(rec);
    if (r.type !== 'assistant') { return out; }
    const content = obj(r.message).content;
    if (!Array.isArray(content)) { return out; }
    for (const raw of content) {
        const b = obj(raw);
        if (b.type !== 'tool_use' || !str(b.id) || !CLAUDE_EDIT_TOOLS.has(String(b.name))) { continue; }
        const input = obj(b.input);
        const p = str(input.file_path) ?? str(input.notebook_path);
        if (p) { out.set(String(b.id), normalizeEditPath(p)); }
    }
    return out;
}

const PATCH_HEADER = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm;

/** The file names in an apply_patch text. */
export function patchPaths(text: string): string[] {
    const out: string[] = [];
    for (const m of text.matchAll(PATCH_HEADER)) { const p = m[1].trim(); if (p) { out.push(p); } }
    return out;
}

/** The text of a tool input that may hold a patch: a string, or JSON whose values hold it. */
function inputText(v: unknown): string {
    if (typeof v === 'string') {
        if (!v.includes('*** Begin Patch')) { return ''; }
        try { return inputText(JSON.parse(v) as unknown) || v; } catch { return v; }
    }
    if (Array.isArray(v)) { return v.map(inputText).filter(Boolean).join('\n'); }
    if (v && typeof v === 'object') { return Object.values(v).map(inputText).filter(Boolean).join('\n'); }
    return '';
}

export interface EditHit { hour: string; file: string }

/** Codex: the edits in one rollout (its complete JSON lines). Relative patch paths are resolved against `cwd`. */
export function editedPathsCodex(lines: readonly string[], cwd?: string): EditHit[] {
    const changes: EditHit[] = [];
    const patches: EditHit[] = [];
    const resolve = (p: string): string => normalizeEditPath(cwd && !path.isAbsolute(p) && !/^[A-Za-z]:[\\/]/.test(p) ? path.join(cwd, p) : p);
    for (const line of lines) {
        const isChange = line.includes('"FileChange"');
        if (!isChange && !line.includes('*** Begin Patch')) { continue; }
        let o: Record<string, unknown>;
        try { o = obj(JSON.parse(line) as unknown); } catch { continue; }
        const hour = hourOf(str(o.timestamp));
        if (!hour) { continue; }
        const p = obj(o.payload);
        const item = obj(p.item);
        if (isChange && item.type === 'FileChange') {
            for (const f of Object.keys(obj(item.changes))) { changes.push({ hour, file: resolve(f) }); }
            continue;
        }
        if (p.type !== 'custom_tool_call' && p.type !== 'function_call') { continue; }
        for (const f of patchPaths(inputText(p.input ?? p.arguments))) { patches.push({ hour, file: resolve(f) }); }
    }
    return changes.length > 0 ? changes : patches;
}

/** Copilot: the distinct files one request edited. */
export function editedPathsCopilot(request: unknown): string[] {
    const out = new Set<string>();
    const response = obj(request).response;
    for (const part of Array.isArray(response) ? response : []) {
        const p = obj(part);
        if (p.kind !== 'textEditGroup') { continue; }
        const u = obj(p.uri);
        if (u.scheme !== undefined && u.scheme !== 'file') { continue; }
        const f = str(u.fsPath) ?? str(u.path);
        if (f) { out.add(normalizeEditPath(f)); }
    }
    return [...out];
}

export interface TopFile {
    /** Shown text: relative to the workspace folder that holds the file, else the path with the home folder as `~`. */
    path: string;
    edits: number;
    chats: number;
    inWorkspace: boolean;
}

/** Where a file sits, given the open workspace folders: the relative path, or undefined when outside them all. */
export function workspaceRelative(file: string, folders: readonly string[]): string | undefined {
    const win = /^[A-Za-z]:[\\/]/.test(file);
    const norm = (p: string): string => (win ? normalizeEditPath(p).replace(/\//g, '\\').toLowerCase() : p);
    const f = norm(file);
    for (const folder of folders) {
        const d = norm(folder).replace(/[\\/]+$/, '');
        const sep = win ? '\\' : '/';
        if (f.startsWith(d + sep)) { return file.slice(d.length + 1).replace(/\\/g, '/'); }
    }
    return undefined;
}

/**
 * The files edited most: `edits` maps an absolute path to its count and the chats that edited it.
 * `home` shortens paths outside the workspace folders.
 */
export function topFiles(edits: ReadonlyMap<string, { edits: number; chats: ReadonlySet<string> }>, folders: readonly string[], home?: string, limit = TOP_FILES): (TopFile & { file: string })[] {
    const rows = [...edits.entries()].map(([file, e]) => {
        const rel = workspaceRelative(file, folders);
        const shown = rel ?? (home && file.toLowerCase().startsWith(home.toLowerCase()) ? `~${file.slice(home.length).replace(/\\/g, '/')}` : file);
        return { file, path: shown, edits: e.edits, chats: e.chats.size, inWorkspace: rel !== undefined };
    });
    rows.sort((a, b) => b.edits - a.edits || b.chats - a.chats || a.path.localeCompare(b.path));
    return rows.slice(0, limit);
}
