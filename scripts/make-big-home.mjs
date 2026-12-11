#!/usr/bin/env node
/**
 * A synthetic home for timing the status line on a large history (linux layout, from the test fixtures):
 *
 *   node scripts/make-big-home.mjs <dir> [--chats 1200] [--today-mb 100]
 *
 * <dir> must not exist. It gets `--chats` Claude Code and Copilot chats last written two days ago, and two Claude Code
 * chats written today whose lines are repeated up to about `--today-mb` MB each (dates moved to today). Fixture text
 * only: no real chat.
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures');

export function makeBigHome(dir, { chats = 1200, todayMb = 100, now = Date.now() } = {}) {
    if (fs.existsSync(dir)) { throw new Error(`${dir} exists`); }
    const old = (now - 2 * 86_400_000) / 1000;
    const claudeText = fs.readFileSync(path.join(FIXTURES, 'claude-session.jsonl'), 'utf8');
    const copilotText = fs.readFileSync(path.join(FIXTURES, 'copilot-session.jsonl'), 'utf8');
    const write = (file, text, mtime) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); if (mtime) { fs.utimesSync(file, mtime, mtime); } };
    const uuid = (i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`;
    const half = Math.floor(chats / 2);
    for (let i = 0; i < half; i++) { write(path.join(dir, '.claude', 'projects', `-home-test-p${i % 40}`, `${uuid(i)}.jsonl`), claudeText, old); }
    for (let i = 0; i < chats - half; i++) {
        const ws = path.join(dir, '.config', 'Code', 'User', 'workspaceStorage', `hash-${i % 300}`);
        if (!fs.existsSync(path.join(ws, 'workspace.json'))) { write(path.join(ws, 'workspace.json'), JSON.stringify({ folder: `file:///home/test/w${i % 300}` })); }
        write(path.join(ws, 'chatSessions', `${uuid(i)}.jsonl`), copilotText, old);
    }
    const day = new Date(now).toISOString().slice(0, 10);
    const todayLines = claudeText.split('2026-11-20').join(day);
    const target = todayMb * 1024 * 1024;
    for (const n of [900001, 900002]) {
        const file = path.join(dir, '.claude', 'projects', '-home-test-today', `${uuid(n)}.jsonl`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const fd = fs.openSync(file, 'w');
        let size = 0;
        while (size < target) { fs.writeSync(fd, todayLines); size += Buffer.byteLength(todayLines); }
        fs.closeSync(fd);
    }
    return { dir, chats, todayMb };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const args = process.argv.slice(2);
    const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : d; };
    const dir = args[0];
    if (!dir) { console.error('usage: make-big-home.mjs <dir> [--chats 1200] [--today-mb 100]'); process.exit(1); }
    const r = makeBigHome(path.resolve(dir), { chats: opt('--chats', 1200), todayMb: opt('--today-mb', 100) });
    console.log(`${r.dir}: ${r.chats} old chats, 2 chats of ${r.todayMb} MB written today`);
}
