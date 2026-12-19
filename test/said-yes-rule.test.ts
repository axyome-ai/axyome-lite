/** R-1…R-11: which replies only tell the AI to go ahead. All replies are invented. */
import * as crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { isGoAhead, ownText, RULE_WORDS } from '../said-yes/src/rule';

const all = (replies: string[]): boolean[] => replies.map(isGoAhead);

describe('isGoAhead', () => {
    it('R-1 plain go-aheads', () => {
        expect(all(['go', 'Yes', 'ok, proceed', 'approve all as recommended'])).toEqual([true, true, true, true]);
    });
    it('R-2 references to the plan are ignored', () => {
        expect(all(['go 1,2', 'go option A', 'implement #12, build 1.2.3', 'go PLAN-ID-01'])).toEqual([true, true, true, true]);
    });
    it('R-3 a plain finishing verb counts on its own', () => {
        expect(all(['push it', 'commit push', 'do it'])).toEqual([true, true, true]);
    });
    it('R-4 a question never counts', () => {
        expect(all(['go?', 'what next ?'])).toEqual([false, false]);
    });
    it('R-5 new work, a status check, a sync or any unknown word does not count; the word lists are the tested ones', () => {
        expect(all(['go and add sound', 'status', 'sync', 'why', 'go why'])).toEqual([false, false, false, false, false]);
        const lists = [RULE_WORDS.go, RULE_WORDS.do, RULE_WORDS.filler].map((l) => [...l].sort().join(' ')).join('|');
        expect(crypto.createHash('sha256').update(lists).digest('hex')).toBe('f7081f0de22a00fd975f0a0f5ac86c9d5aff4abf3d3e94d471c4bc3ae7435c47');
    });
    it('R-6 a report that something is done does not count', () => {
        expect(all(['merge done', 'finished'])).toEqual([false, false]);
    });
    it('R-7 a report with a go-ahead word counts', () => {
        expect(isGoAhead('done, go')).toBe(true);
    });
    it('R-8 long replies do not count: more than 12 words, or more than 16 with the references', () => {
        expect(isGoAhead(Array(12).fill('go').join(' '))).toBe(true);
        expect(isGoAhead(Array(13).fill('go').join(' '))).toBe(false);
        expect(isGoAhead(`go ${Array.from({ length: 15 }, (_, i) => i + 1).join(' ')}`)).toBe(true);
        expect(isGoAhead(`go ${Array.from({ length: 16 }, (_, i) => i + 1).join(' ')}`)).toBe(false);
    });
    it('R-9 a pasted block is new information', () => {
        const reply = 'go <pasted_content id="1">some text</pasted_content id="1">';
        expect(isGoAhead(reply)).toBe(false);
        expect(ownText(reply)).toBe('go  ⟦paste⟧');
    });
    it('R-10 a curly apostrophe is an apostrophe; another language and an empty reply do not count', () => {
        expect(all(['go, don’t wait', 'oui', 'sí', ''])).toEqual([true, false, false, false]);
    });
    it('R-11 a refusal does not count; "don\'t stop" and "don\'t wait" are no refusals', () => {
        expect(all(["don't push", 'dont commit', 'don’t do it', "don't go", "go, but don't push", "yes, don't push it", "wait, don't start the build", 'stop the build', 'stop push', "don't"]))
            .toEqual(Array(10).fill(false));
        expect(all(["go, don't stop", 'push it, dont wait', "don't stop the build", 'go non-stop', 'push and stop', 'go until done, then stop']))
            .toEqual(Array(6).fill(true));
    });
});
