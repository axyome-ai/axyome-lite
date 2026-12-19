/** T-1…T-10: which messages are replies a person typed. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { applyRecord, newReplyState, readReplies } from '../said-yes/src/replies';
import { tmpDir } from './helpers';
import { ai, aiTool, me } from './said-yes-fixtures';

const AT = '2026-03-03T12:00:00.000Z';
const repliesOf = (...records: unknown[]): string[] => {
    const state = newReplyState();
    for (const r of records) { applyRecord(r, state); }
    return state.replies.map((x) => x.text);
};

describe('applyRecord', () => {
    it('T-1 a typed message after a finished AI message is a reply, with its own time', () => {
        const state = newReplyState();
        applyRecord(ai('Ready.'), state);
        applyRecord(me('go', AT), state);
        expect(state.replies).toEqual([{ at: AT, text: 'go', ai: 'Ready.' }]);
    });
    it('T-2 not after a tool call, and only the first message after the AI', () => {
        expect(repliesOf(aiTool(), me('go'))).toEqual([]);
        expect(repliesOf(ai('Ready.'), me('go'), me('yes'))).toEqual(['go']);
    });
    it('T-3 not in a subagent, and a subagent message is not the AI message answered', () => {
        expect(repliesOf(ai('Ready.'), me('go', AT, { isSidechain: true }))).toEqual([]);
        expect(repliesOf(ai('Ready.', { isSidechain: true }), me('go'))).toEqual([]);
    });
    it('T-4 not an automatic message or a summary', () => {
        expect(repliesOf(ai('Ready.'), me('go', AT, { isMeta: true }))).toEqual([]);
        expect(repliesOf(ai('Ready.'), me('go', AT, { isCompactSummary: true }))).toEqual([]);
    });
    it('T-5 a tool result is no reply, and the next typed message still is', () => {
        const block = { type: 'user', timestamp: AT, message: { content: [{ type: 'tool_result', content: 'ok' }] } };
        expect(repliesOf(ai('Ready.'), me('ok', AT, { toolUseResult: {} }), block, me('go'))).toEqual(['go']);
    });
    it('T-6 not a message whose sender is not a person', () => {
        expect(repliesOf(ai('Ready.'), me('go', AT, { origin: { kind: 'peer' } }))).toEqual([]);
        expect(repliesOf(ai('Ready.'), me('go', AT, { origin: { kind: 'human' } }))).toEqual(['go']);
    });
    it('T-7 not a notification or a message from another session', () => {
        for (const t of ['<task-notification>go</task-notification>', '<cross-session-message>go</cross-session-message>', '<teammate-message>go</teammate-message>']) {
            expect(repliesOf(ai('Ready.'), me(t)), t).toEqual([]);
        }
    });
    it('T-8 not an interruption', () => {
        expect(repliesOf(ai('Ready.'), me('[Request interrupted by user]'))).toEqual([]);
    });
});

describe('readReplies', () => {
    it('T-9 a reply copied into a resumed chat counts once', async () => {
        const dir = tmpDir();
        const lines = [ai('Ready.'), me('go')].map((x) => JSON.stringify(x)).join('\n');
        const files = ['a.jsonl', 'b.jsonl'].map((f) => path.join(dir, f));
        for (const f of files) { fs.writeFileSync(f, lines); }
        expect((await readReplies(files)).replies).toHaveLength(1);
    });
    it('T-10 a damaged line is skipped; a missing file is counted as unreadable', async () => {
        const file = path.join(tmpDir(), 'a.jsonl');
        const good = (t: string): string => [ai(t), me(`go ${t}`)].map((x) => JSON.stringify(x)).join('\n');
        fs.writeFileSync(file, `${good('one')}\n{"type":"user","message":\n${good('two')}`);
        const r = await readReplies([file, `${file}.gone`]);
        expect(r.replies.map((x) => x.text)).toEqual(['go one', 'go two']);
        expect(r.unreadable).toBe(1);
    });
});
