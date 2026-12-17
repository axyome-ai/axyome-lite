// A Copilot .jsonl key path can never write to a shared prototype (__proto__, constructor, prototype).
// The parser is generated from Axyome XM (`npm run sync`); these cases drive it through Lite's own entry point.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCopilotSession, sessionToConversation } from '../src/read/copilot';

const lines = (...o: unknown[]): string => o.map((x) => JSON.stringify(x)).join('\n') + '\n';
const PROTOS: object[] = [Object.prototype, Array.prototype, Function.prototype];

function scrub(): void {
    for (const p of PROTOS) {
        if (Object.prototype.hasOwnProperty.call(p, 'polluted')) { delete (p as Record<string, unknown>).polluted; }
    }
}
const polluted = (): boolean => PROTOS.some((p) => Object.prototype.hasOwnProperty.call(p, 'polluted'));

const INIT = {
    kind: 0,
    v: {
        version: 3, sessionId: 'lite-af02',
        requests: [{ requestId: 'r1', timestamp: Date.UTC(2026, 11, 16, 12), message: { text: 'how do I export a chat' }, response: [{ value: 'Use Export.' }] }],
    },
};

describe('AUDIT-FIX-02 #397 — Lite parseCopilotSession refuses unsafe key paths', () => {
    afterEach(() => { scrub(); vi.restoreAllMocks(); });

    it('L1: __proto__ (kind 1, kind 2) and constructor.prototype (kind 1) lines pollute nothing', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const s = parseCopilotSession(lines(
                INIT,
                { kind: 1, k: ['__proto__', 'polluted'], v: 1 },
                { kind: 2, k: ['__proto__', 'polluted'], v: [1] },
                { kind: 1, k: ['requests', 0, 'constructor', 'prototype', 'polluted'], v: 1 },
            ), true);
            expect(({} as Record<string, unknown>).polluted).toBeUndefined();
            expect(polluted()).toBe(false);
            expect(s.requests).toHaveLength(1);
        } finally { scrub(); }
    });

    it('L2: a poisoned line beside a real request still gives that one turn, with its text', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const s = parseCopilotSession(lines(INIT, { kind: 1, k: ['__proto__', 'polluted'], v: 'x' }), true);
            const c = sessionToConversation(s, { id: 'lite-af02', file: '/tmp/lite-af02.jsonl', project: undefined } as never);
            const users = c.turns.filter((t) => t.role === 'user');
            expect(users).toHaveLength(1);
            expect(users[0].text).toContain('how do I export a chat');
            expect(polluted()).toBe(false);
        } finally { scrub(); }
    });
});
