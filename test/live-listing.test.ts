/** NX-T3…NX-T5 (#382): the status bar and the dashboard count chats and turns written after VS Code started; NX-T10 (host): the welcome flag. */
import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type * as vscodeTypes from 'vscode';
import { activate } from '../src/extension';
import type { FileSummary, UsageRef } from '../src/usage/summary';
import { runWorker, UsageService, WORKER_KIND, type WorkerOut } from '../src/usage/worker';
import { ChatsPanel, WELCOME_KEY } from '../src/vscode/chats-panel';
import type { Boot, HostMessage, UsageView } from '../src/vscode/chats-protocol';
import { createMemento, createVscodeMock } from './__mocks__/vscode';
import { makeTmpHome, tmpDir, type TmpHome } from './helpers';

type Mock = ReturnType<typeof createVscodeMock>;
type View = Mock['panels'][number];

const SID = '11111111-1111-4111-8111-111111111111';

/** One user prompt and its answer, stamped now, in Claude Code's format (as the fixture). */
function promptLines(cwd: string, sid: string, n: number): string {
    const at = new Date().toISOString();
    const user = { sessionId: sid, cwd, version: '2.1.0', entrypoint: 'claude-vscode', userType: 'external', type: 'user', uuid: `live-u-${n}`, parentUuid: null, timestamp: at, message: { role: 'user', content: `A prompt written after start-up ${n}` } };
    const answer = { sessionId: sid, cwd, version: '2.1.0', entrypoint: 'claude-vscode', userType: 'external', type: 'assistant', uuid: `live-a-${n}`, parentUuid: `live-u-${n}`, requestId: `req_live_${n}`, timestamp: at, message: { role: 'assistant', model: 'claude-test', content: [{ type: 'text', text: 'Done.' }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } };
    return `${JSON.stringify(user)}\n${JSON.stringify(answer)}\n`;
}

const finals = (v: View): UsageView[] => (v.posted as HostMessage[]).flatMap((x) => (x.type === 'usage' && !x.partial ? [x.usage] : []));

async function fromPage(v: View, msg: unknown): Promise<void> {
    for (const h of v.messageHandlers) { h(msg); }
    await new Promise((r) => setTimeout(r, 10));
}

async function until(test: () => boolean, ms = 8000): Promise<boolean> {
    const t0 = Date.now();
    while (!test() && Date.now() - t0 < ms) { await new Promise((r) => setTimeout(r, 25)); }
    return test();
}

let h: TmpHome;
let saved: { HOME?: string; CODEX_HOME?: string };

beforeEach(() => {
    h = makeTmpHome();
    saved = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
    process.env.HOME = h.home;
    delete process.env.CODEX_HOME;
});
afterEach(() => {
    process.env.HOME = saved.HOME;
    if (saved.CODEX_HOME === undefined) { delete process.env.CODEX_HOME; } else { process.env.CODEX_HOME = saved.CODEX_HOME; }
    ChatsPanel.current = undefined;
    ChatsPanel.pending = undefined;
});

function start(): { m: Mock; context: vscodeTypes.ExtensionContext } {
    const m = createVscodeMock();
    const context = {
        subscriptions: [] as { dispose(): void }[],
        globalState: createMemento(),
        globalStorageUri: { fsPath: tmpDir('lite-storage-') },
        extension: { packageJSON: { version: '0.4.2' } },
    } as unknown as vscodeTypes.ExtensionContext;
    activate(context, m as unknown as typeof vscodeTypes);
    return { m, context };
}

describe('live listing (#382)', () => {
    it('NX-T3 a prompt written after start-up reaches the dashboard and the status bar at the next scan, without Refresh', async () => {
        const { m, context } = start();
        try {
            await m.commands.executeCommand('axyomeLite.openDashboard');
            const v = m.panels.find((p) => p.viewType === 'axyomeLite.dashboard') as View;
            expect(v).toBeTruthy();
            await fromPage(v, { command: 'ready' });
            await fromPage(v, { command: 'usage', period: 'today' });
            expect(await until(() => finals(v).length >= 1)).toBe(true);
            const before = finals(v)[finals(v).length - 1].home.today.prompts;

            // The user goes on prompting in an open Claude Code chat; nobody clicks Refresh.
            fs.appendFileSync(h.files.claude1, promptLines('/home/test/demo-repo', SID, 1));
            // The status bar's next refresh (here: the window regains focus, as every 5 minutes).
            m.fireWindowState(true);

            const counted = await until(() => finals(v).some((u) => u.home.today.prompts === before + 1));
            expect(counted).toBe(true);
            const item = m.statusItems.find((s) => s.id === 'axyomeLite.status');
            expect(await until(() => (item?.text ?? '').includes(String(before + 1)))).toBe(true);
        } finally {
            for (const s of context.subscriptions) { s.dispose(); }
        }
    }, 20000);

    it('NX-T10 (host) ChatsPanel.attach: the first page ever is built with welcome and the version; a page built after a restart has no welcome', async () => {
        const bootOf = (html: string): Boot => { const i = html.indexOf('id="boot">') + 10; return JSON.parse(html.slice(i, html.indexOf('</script>', i))) as Boot; };
        const first = start();
        await first.m.commands.executeCommand('axyomeLite.openDashboard');
        const v1 = first.m.panels.find((p) => p.viewType === 'axyomeLite.dashboard') as View;
        expect(bootOf(v1.html)).toMatchObject({ welcome: true, version: '0.4.2', xmInstalled: false });
        expect(first.context.globalState.get(WELCOME_KEY)).toBe(true);
        for (const s of first.context.subscriptions) { s.dispose(); }
        ChatsPanel.current = undefined;

        // VS Code restarted: same globalState, a new extension host.
        const m2 = createVscodeMock({ xmInstalled: true });
        const context2 = { ...first.context, subscriptions: [] as { dispose(): void }[] } as unknown as vscodeTypes.ExtensionContext;
        activate(context2, m2 as unknown as typeof vscodeTypes);
        await m2.commands.executeCommand('axyomeLite.openDashboard');
        const v2 = m2.panels.find((p) => p.viewType === 'axyomeLite.dashboard') as View;
        expect(bootOf(v2.html)).toMatchObject({ welcome: false, xmInstalled: true });
        for (const s of context2.subscriptions) { s.dispose(); }
    });

    it('NX-T4 runWorker with listing options lists the chats itself: a chat created after the first scan is listed and counted', async () => {
        const discover = { home: h.home, platform: 'linux', env: {} };
        const run = async (cached: Record<string, FileSummary>): Promise<WorkerOut[]> => {
            const out: WorkerOut[] = [];
            await runWorker({ kind: WORKER_KIND, refs: [], discover, cached }, (msg) => out.push(msg), () => undefined);
            return out;
        };
        const first = await run({});
        const listing1 = first.find((x) => x.type === 'listing');
        const done1 = first.find((x) => x.type === 'done');
        expect(listing1?.type === 'listing' && listing1.discovery.sessions.length).toBeGreaterThan(0);
        expect(listing1?.type === 'listing' && listing1.discovery.sessions.map((x) => x.file)).toContain(h.files.claude1);

        const sid = '99999999-0000-4000-8000-000000000001';
        const fresh = path.join(h.claudeRoot, '-home-test-new-project', `${sid}.jsonl`);
        fs.mkdirSync(path.dirname(fresh), { recursive: true });
        fs.writeFileSync(fresh, promptLines('/home/test/new-project', sid, 1));

        const second = await run(done1?.type === 'done' ? done1.files : {});
        const listing2 = second.find((x) => x.type === 'listing');
        const done2 = second.find((x) => x.type === 'done');
        expect(listing2?.type === 'listing' && listing2.discovery.sessions.map((x) => x.id)).toContain(`claude:${sid}`);
        const summary = done2?.type === 'done' ? done2.files[fs.realpathSync(fresh)] ?? done2.files[fresh] : undefined;
        expect(summary).toBeTruthy();
        expect(summary?.hours.reduce((n, x) => n + x.prompts, 0)).toBe(1);
        // The listing comes before the figures, so the host can update the Chats view first.
        expect(second.findIndex((x) => x.type === 'listing')).toBeLessThan(second.findIndex((x) => x.type === 'done'));
    });

    it('NX-T5 UsageService with discover: a stale list of refs is ignored, and every scan reports its fresh listing first', async () => {
        const listings: string[][] = [];
        const svc = new UsageService({
            storageDir: tmpDir('lite-storage-'),
            cacheEnabled: () => true,
            discover: () => ({ home: h.home, platform: 'linux', env: {} }),
            onListing: (d) => listings.push(d.sessions.map((x) => x.id)),
        });
        const stale: UsageRef[] = [{ assistant: 'claude', id: 'claude:gone', file: '/nowhere/gone.jsonl', size: 10, mtimeMs: 1 }];
        const a = await svc.summaries(stale);
        expect(a.files.map((f) => f.file)).not.toContain('/nowhere/gone.jsonl');
        expect(a.files.map((f) => f.file)).toContain(fs.realpathSync(h.files.claude1));
        expect(listings).toHaveLength(1);

        const sid = '99999999-0000-4000-8000-000000000002';
        const fresh = path.join(h.claudeRoot, '-home-test-new-project', `${sid}.jsonl`);
        fs.mkdirSync(path.dirname(fresh), { recursive: true });
        fs.writeFileSync(fresh, promptLines('/home/test/new-project', sid, 2));
        const b = await svc.summaries(stale);
        expect(listings).toHaveLength(2);
        expect(listings[1]).toContain(`claude:${sid}`);
        expect(b.files.some((f) => f.id === `claude:${sid}`)).toBe(true);
    });
});
