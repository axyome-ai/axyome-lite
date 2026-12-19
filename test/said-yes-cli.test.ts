/** L-1…L-10: the command. */
import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { runSaidYes, type SaidYesIo } from '../said-yes/src/cli';
import { tmpDir } from './helpers';
import { chatHome } from './said-yes-fixtures';

const NOW = new Date(2026, 2, 31, 15, 0).getTime();
const at = (day: number, hour = 9): string => new Date(2026, 2, day, hour, 0).toISOString();
const THREE_OF_FIVE: [string, string][] = [['go', at(30)], ['yes', at(30, 10)], ['push it', at(31)], ['why?', at(31, 10)], ['add a zebra test', at(31, 11)]];

interface Run { code: number; out: string; err: string; asked: string[] }
async function run(argv: string[], home: string, answers?: (string | null)[], io: Partial<SaidYesIo> = {}): Promise<Run> {
    const r: Run = { code: -1, out: '', err: '', asked: [] };
    const queue = [...(answers ?? [])];
    r.code = await runSaidYes(argv, {
        out: (s) => { r.out += s; }, err: (s) => { r.err += s; }, home, env: {}, now: NOW,
        ...(answers ? { ask: async (q: string) => { r.asked.push(q); r.out += q; return queue.length ? queue.shift()! : null; } } : {}),
        ...io,
    });
    return r;
}
const filesIn = (dir: string): string[] => fs.readdirSync(dir).sort();

describe('runSaidYes', () => {
    it('L-1 prints the number, and no chat text', async () => {
        const r = await run([], chatHome(THREE_OF_FIVE).home);
        expect(r.code).toBe(0);
        expect(r.out).toContain('at least 3 times in 30 days');
        expect(r.out).toContain('3 of the 5 replies you typed. Best day: 30 March, 2 times.');
        expect(r.out).not.toContain('zebra');
    });
    it('L-2 no chats: exit 2 and the folder; CLAUDE_CONFIG_DIR and --dir point elsewhere', async () => {
        const empty = tmpDir();
        const none = await run([], empty);
        expect(none.code).toBe(2);
        expect(none.err).toContain(path.join(empty, '.claude', 'projects'));
        const h = chatHome(THREE_OF_FIVE);
        expect((await run([], empty, undefined, { env: { CLAUDE_CONFIG_DIR: path.join(h.home, '.claude') } })).out).toContain('at least 3 times');
        expect((await run(['--dir', h.projects], empty)).out).toContain('at least 3 times');
    });
    it('L-3 wrong use: exit 1', async () => {
        const { home } = chatHome(THREE_OF_FIVE);
        for (const argv of [['--nope'], ['-o'], ['-o', 'x'], ['check', '--json'], ['--json', '--card']]) {
            expect((await run(argv, home)).code, argv.join(' ')).toBe(1);
        }
    });
    it('L-4 --json: numbers and dates only', async () => {
        const r = await run(['--json'], chatHome(THREE_OF_FIVE).home);
        expect(JSON.parse(r.out)).toEqual({ from: '2026-03-02', to: '2026-03-31', days: 30, goAheads: 3, replies: 5, bestDay: { date: '2026-03-30', count: 2 } });
    });
    it('L-5 nobody at the terminal: no question, nothing written', async () => {
        const dir = tmpDir();
        const cwd = process.cwd();
        process.chdir(dir);
        try {
            const r = await run([], chatHome(THREE_OF_FIVE).home);
            expect(r.out).not.toContain('Save a picture');
            expect(filesIn(dir)).toEqual([]);
        } finally { process.chdir(cwd); }
    });
    it('L-6 answer y: exactly two files; a second time is refused without --force', async () => {
        const dir = tmpDir();
        const { home } = chatHome(THREE_OF_FIVE);
        const cwd = process.cwd();
        process.chdir(dir);
        try {
            expect((await run([], home, ['y'])).code).toBe(0);
            expect(filesIn(dir)).toEqual(['said-yes-2026-03-31.html', 'said-yes-2026-03-31.svg']);
            expect((await run([], home, ['y'])).code).toBe(4);
        } finally { process.chdir(cwd); }
        expect((await run(['--card', '-o', dir, '--force'], home)).code).toBe(0);
        // A folder that cannot be made: one line, exit 3, no crash.
        const broken = await run(['--card', '-o', path.join(dir, 'said-yes-2026-03-31.svg', 'x')], home);
        expect([broken.code, broken.err.trim().split('\n').length]).toEqual([3, 1]);
        expect(broken.err).toContain('could not be saved');
    });
    it('L-7 Enter, n or no answer: nothing written', async () => {
        const dir = tmpDir();
        const { home } = chatHome(THREE_OF_FIVE);
        const cwd = process.cwd();
        process.chdir(dir);
        try {
            for (const a of ['', 'n', null]) {
                const r = await run(['-o', dir], home, [a]);
                expect([r.code, r.asked.length]).toEqual([0, 1]);
            }
            expect(filesIn(dir)).toEqual([]);
        } finally { process.chdir(cwd); }
    });
    it('L-8 never writes inside the chat folder', async () => {
        const h = chatHome(THREE_OF_FIVE);
        const before = filesIn(h.projects);
        expect((await run(['--card', '-o', h.projects], h.home)).code).toBe(4);
        // Also through a link, into a folder that does not exist yet.
        const link = path.join(tmpDir(), 'link');
        fs.symlinkSync(h.projects, link, 'junction');
        expect((await run(['--card', '-o', path.join(link, 'new', 'folder')], h.home)).code).toBe(4);
        expect(filesIn(h.projects)).toEqual(before);
    });
    it('L-9 check: one question per reply, the rule stays hidden, the last line is the result', async () => {
        const many = [
            ...Array.from({ length: 30 }, (_, i): [string, string] => [`go ${i + 1}`, at(20)]),
            ...Array.from({ length: 30 }, (_, i): [string, string] => [`why number ${i + 1}?\u001b[31m`, at(21)]),
        ];
        const { home } = chatHome(many, 'Ready. The token is ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789');
        const r = await run(['check'], home, ['maybe', ...Array<string>(50).fill('y')]);
        expect(r.code).toBe(0);
        expect(r.asked).toHaveLength(51); // "maybe" is asked again
        const lines = r.out.trimEnd().split('\n');
        expect(lines[lines.length - 1]).toBe('said-yes check 0.0.0-dev: agreed 25 of 50, counted right 25 of 25, left out right 0 of 25');
        expect(lines.slice(0, -1).join('\n')).not.toMatch(/counted right|left out|rule/i);
        expect(r.out).not.toContain('\u001b');
        expect(r.out).not.toContain('ghp_abcdef');
        const stopped = await run(['check'], home, ['y', 'q']);
        expect([stopped.code, stopped.out.includes('Nothing was kept')]).toEqual([0, true]);
        expect((await run(['check'], home)).code).toBe(1); // nobody to answer
        expect((await run(['check'], chatHome(THREE_OF_FIVE).home, ['y'])).code).toBe(2); // too few replies
    });
    it('L-10 --help and --version', async () => {
        const home = tmpDir();
        const help = await run(['--help'], home);
        expect([help.code, help.out.includes('said-yes check')]).toEqual([0, true]);
        expect(await run(['--version'], home)).toMatchObject({ code: 0, out: '0.0.0-dev\n' });
    });
});
