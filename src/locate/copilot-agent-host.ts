/**
 * Copilot chats kept by VS Code's Copilot agent host (#411).
 *
 *   <root>/<sessionId>/events.jsonl    one JSON record per line, written by the agent host
 *   <root>/<sessionId>/workspace.yaml  flat `key: value` lines: client_name, cwd, git_root, ...
 *
 * root = $COPILOT_HOME/session-state, else <home>/.copilot/session-state. Seen on macOS (VS Code 1.151) and
 * Windows. Only chats written by VS Code are read (`client_name: vscode-agent-host`, or no client named, as in
 * older folders); another client's format was never seen, so its chats are counted as not read.
 * Listing reads only workspace.yaml and stats: no chat content.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { SessionRef } from '../model';
import { realpathWithin } from './safe-path';

export const VSCODE_AGENT_HOST_CLIENT = 'vscode-agent-host';
export const AGENT_HOST_EDITOR = 'Code (agent host)';
const EVENTS = 'events.jsonl';

/** `$COPILOT_HOME/session-state` when COPILOT_HOME is set, else `<home>/.copilot/session-state`. */
export function agentHostRoot(env: Record<string, string | undefined>, home: string): string {
    const copilotHome = (env.COPILOT_HOME ?? '').trim();
    return copilotHome ? path.join(copilotHome, 'session-state') : path.join(home, '.copilot', 'session-state');
}

export interface AgentHostWorkspace { clientName?: string; gitRoot?: string; cwd?: string }

/** Flat `key: value` YAML; quotes around a value are removed and further colons kept. */
export function parseWorkspaceYaml(text: string): AgentHostWorkspace {
    const out: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        const m = /^([A-Za-z_]\w*):\s?(.*)$/.exec(line);
        if (!m) { continue; }
        out[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2');
    }
    return { clientName: out.client_name || undefined, gitRoot: out.git_root || undefined, cwd: out.cwd || undefined };
}

/** The last folder name of a POSIX or Windows path; undefined for an empty one. */
function folderName(p: string | undefined): string | undefined {
    if (!p) { return undefined; }
    const last = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    return last || undefined;
}

/** True for `<...>/session-state/<id>/events.jsonl`, the file of an agent-host chat. */
export function isAgentHostFile(file: string): boolean {
    const parts = file.split(/[\\/]+/);
    return parts.length >= 3 && parts[parts.length - 1].toLowerCase() === EVENTS && parts[parts.length - 3].toLowerCase() === 'session-state';
}

export interface AgentHostListing {
    sessions: SessionRef[];
    /** Folders with chat records written by another client (not read). */
    otherClients: number;
}

/** `readText` is the only content read (workspace.yaml); injectable so a test can record every read. */
export function findAgentHostSessions(root: string, readText: (file: string) => string = (f) => fs.readFileSync(f, 'utf8')): AgentHostListing {
    const sessions: SessionRef[] = [];
    let otherClients = 0;
    let names: string[];
    try { names = fs.readdirSync(root); } catch { return { sessions, otherClients }; }
    for (const name of names) {
        const real = realpathWithin(path.join(root, name, EVENTS), root);
        if (!real) { continue; }
        let st: fs.Stats;
        try { st = fs.statSync(real); } catch { continue; }
        if (!st.isFile()) { continue; }
        let ws: AgentHostWorkspace = {};
        try { ws = parseWorkspaceYaml(readText(path.join(root, name, 'workspace.yaml'))); } catch { /* no workspace.yaml: read, with no project */ }
        if (ws.clientName && ws.clientName !== VSCODE_AGENT_HOST_CLIENT) { otherClients += 1; continue; }
        const project = folderName(ws.gitRoot) ?? folderName(ws.cwd);
        sessions.push({
            assistant: 'copilot',
            id: `copilot:${name}`,
            file: real,
            ...(project ? { project } : {}),
            size: st.size,
            mtimeMs: st.mtimeMs,
            editor: AGENT_HOST_EDITOR,
        });
    }
    return { sessions, otherClients };
}
