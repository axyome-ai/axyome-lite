/** FT-1…FT-5: the files each assistant edited, as counts per path; never patch text or content. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { aggregateUsage } from '../src/usage/aggregate';
import { CACHE_FILE, emptyCache, saveUsageCache } from '../src/usage/cache';
import { editedPathsClaude, editedPathsCodex, editedPathsCopilot, topFiles, workspaceRelative } from '../src/usage/files-touched';
import { summarizeFile, type FileSummary, type UsageRef } from '../src/usage/summary';
import { FIXTURES, tmpDir } from './helpers';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const lines = (name: string): string[] => fs.readFileSync(path.join(FIXTURES, name), 'utf8').split('\n').filter(Boolean);
function summary(assistant: UsageRef['assistant'], name: string, id: string): FileSummary {
    const file = path.join(FIXTURES, name);
    const st = fs.statSync(file);
    return summarizeFile({ assistant, id, file, size: st.size, mtimeMs: st.mtimeMs });
}

describe('editedPathsClaude', () => {
    it('FT-1 Edit, Write and MultiEdit counted per file_path; Read not counted; a streamed repeat once', () => {
        const all = lines('claude-edits.jsonl').map((l) => editedPathsClaude(JSON.parse(l) as unknown));
        expect([...all[1].entries()]).toEqual([['edit-2', '/home/test/edit-repo/src/parser.ts']]);
        expect([...all[4].entries()]).toEqual([['edit-3', '/home/test/edit-repo/src/lexer.ts'], ['edit-4', '/home/test/edit-repo/src/parser.ts']]);
        expect(all[0].size + all[3].size + all[5].size).toBe(0);
        const s = summary('claude', 'claude-edits.jsonl', 'claude:edits');
        expect(s.edits).toEqual({
            '2026-11-20T09|/home/test/edit-repo/src/parser.ts': 1,
            '2026-11-20T10|/home/test/edit-repo/src/lexer.ts': 1,
            '2026-11-20T10|/home/test/edit-repo/src/parser.ts': 1,
        });
        expect(JSON.stringify(s.edits)).not.toContain('README.md');
    });
});

describe('editedPathsCodex', () => {
    it('FT-2 Update, Add and Delete paths counted, resolved against the cwd; FileChange items win over patches', () => {
        const hits = editedPathsCodex(lines('codex-patch.jsonl'), '/home/test/patch-repo');
        expect(hits).toEqual([
            { hour: '2026-11-20T07', file: '/home/test/patch-repo/src/utils.ts' },
            { hour: '2026-11-20T07', file: '/home/test/patch-repo/src/added.ts' },
            { hour: '2026-11-20T07', file: '/home/test/patch-repo/src/gone.ts' },
        ]);
        const s = summary('codex', 'codex-patch.jsonl', 'codex:patch');
        expect(Object.keys(s.edits).sort()).toEqual(['2026-11-20T07|/home/test/patch-repo/src/added.ts', '2026-11-20T07|/home/test/patch-repo/src/gone.ts', '2026-11-20T07|/home/test/patch-repo/src/utils.ts']);
        // The same edit recorded both ways is counted once, from the FileChange item.
        const change = JSON.stringify({ timestamp: '2026-11-20T08:00:00.000Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'FileChange', changes: { '/home/test/patch-repo/src/utils.ts': { type: 'update' } } } } });
        expect(editedPathsCodex([...lines('codex-patch.jsonl'), change], '/home/test/patch-repo')).toEqual([{ hour: '2026-11-20T08', file: '/home/test/patch-repo/src/utils.ts' }]);
    });
});

describe('editedPathsCopilot', () => {
    it('FT-3 textEditGroup counted once per request and file; non-file schemes skipped; an older file gives nothing', () => {
        const reqs = lines('copilot-edits.jsonl').slice(1).map((l) => (JSON.parse(l) as { v: unknown[] }).v[0]);
        expect(editedPathsCopilot(reqs[0])).toEqual(['/home/test/copilot-repo/src/app.ts', '/home/test/copilot-repo/src/theme.css']);
        expect(editedPathsCopilot(reqs[1])).toEqual(['/home/test/copilot-repo/src/app.ts']);
        expect(editedPathsCopilot({ response: [{ kind: 'textEditGroup', uri: { fsPath: 'c:\\work\\a.ts', scheme: 'file' } }] })).toEqual(['C:\\work\\a.ts']);
        expect(editedPathsCopilot({})).toEqual([]);
        const s = summary('copilot', 'copilot-edits.jsonl', 'copilot:edits');
        expect(Object.values(s.edits).reduce((a, b) => a + b, 0)).toBe(3);
        const legacy = summary('copilot', 'copilot-legacy.json', 'copilot:legacy');
        expect(legacy.skipped).toBeUndefined();
        expect(legacy.edits).toEqual({});
    });
});

describe('topFiles', () => {
    it('FT-4 workspace-relative paths; a path outside flagged; top 20 by edits', () => {
        const files = [summary('claude', 'claude-edits.jsonl', 'claude:edits'), summary('codex', 'codex-patch.jsonl', 'codex:patch')];
        const u = aggregateUsage(files, { period: 7, now: NOW, offsetMin: 0, workspaceFolders: ['/home/test/edit-repo'], home: '/home/test' });
        expect(u.topFiles[0]).toEqual({ path: 'src/parser.ts', edits: 2, chats: 1, inWorkspace: true });
        expect(u.topFiles.find((f) => f.path === '~/patch-repo/src/utils.ts')).toEqual({ path: '~/patch-repo/src/utils.ts', edits: 1, chats: 1, inWorkspace: false });
        expect(u.topFiles).toHaveLength(5);
        expect(u.topFilePaths[0]).toBe('/home/test/edit-repo/src/parser.ts');
        // The display text never carries the absolute path of a workspace file.
        expect(u.topFiles.some((f) => f.path.startsWith('/home/test/edit-repo'))).toBe(false);

        const many = new Map<string, { edits: number; chats: Set<string> }>();
        for (let i = 0; i < 25; i++) { many.set(`/work/alpha/f${String(i).padStart(2, '0')}.ts`, { edits: i + 1, chats: new Set(['a']) }); }
        const top = topFiles(many, ['/work/alpha']);
        expect(top).toHaveLength(20);
        expect(top[0]).toMatchObject({ path: 'f24.ts', edits: 25 });
        expect(top.at(-1)).toMatchObject({ path: 'f05.ts', edits: 6 });
        expect(workspaceRelative('C:\\Repo\\src\\a.ts', ['c:\\repo\\'])).toBe('src/a.ts');
        expect(workspaceRelative('/work/alphabet/x.ts', ['/work/alpha'])).toBeUndefined();
    });
});

describe('summarizeFile and the cache', () => {
    it('FT-5 the cache JSON of the three edit fixtures holds counts and paths only', () => {
        const dir = tmpDir();
        const s = [summary('claude', 'claude-edits.jsonl', 'claude:edits'), summary('codex', 'codex-patch.jsonl', 'codex:patch'), summary('copilot', 'copilot-edits.jsonl', 'copilot:edits')];
        expect(saveUsageCache(dir, { ...emptyCache(), files: Object.fromEntries(s.map((x) => [x.file, x])) })).toBe('saved');
        const json = fs.readFileSync(path.join(dir, CACHE_FILE), 'utf8');
        const forbidden = [
            'Refactor the parser module', 'Splitting the parser now.', 'oldParserName', 'newParserName', 'lexerSecretBody', 'parseFirstToken', '# Edit repo readme',
            'Rename the helper in utils', 'oldHelperName', 'newHelperName', 'addedFileBody', 'Renamed the helper', '*** Begin Patch', '*** Update File', 'Success. Updated',
            'Add a dark theme', 'Adding the theme.', 'darkThemeSecret', 'background: black', 'applyTheme', 'Use the theme on start',
        ];
        for (const t of forbidden) { expect(json, t).not.toContain(t); }
        expect(json).toContain('/home/test/edit-repo/src/parser.ts');
        expect(json).toContain('/home/test/patch-repo/src/gone.ts');
        expect(json).toContain('/home/test/copilot-repo/src/theme.css');
    });
});
