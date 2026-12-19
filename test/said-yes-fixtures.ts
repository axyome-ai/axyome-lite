/** Invented Claude Code records and a chat folder for the said-yes tests. */
import * as fs from 'fs';
import * as path from 'path';
import { tmpDir } from './helpers';

let n = 0;
export const ai = (text: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'assistant', uuid: `a${++n}`, message: { id: `m${n}`, content: [{ type: 'text', text }] }, ...over,
});
export const aiTool = (): Record<string, unknown> => ({
    type: 'assistant', uuid: `a${++n}`, message: { id: `m${n}`, content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', name: 'Read', input: {} }] },
});
export const me = (text: string, at = '2026-03-03T12:00:00.000Z', over: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'user', uuid: `u${++n}`, timestamp: at, message: { content: text }, ...over,
});

export interface ChatHome { home: string; projects: string; file: string }

/** A home with one chat: each [reply, time] follows a finished AI message. */
export function chatHome(replies: readonly (readonly [string, string])[], aiText = 'The plan is ready. Shall I go on?'): ChatHome {
    const home = tmpDir('said-yes-home-');
    const projects = path.join(home, '.claude', 'projects');
    const file = path.join(projects, '-home-test-secret-project', 'chat-1.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, replies.flatMap(([r, at]) => [ai(aiText), me(r, at)]).map((x) => JSON.stringify(x)).join('\n'));
    return { home, projects, file };
}
