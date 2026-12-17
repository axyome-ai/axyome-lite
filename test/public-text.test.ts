/** T-1…T-4: public names, honest claims, manifest facts, no internal references. */
import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { beforeAll, describe, expect, it } from 'vitest';

interface ExportModule {
    INTERNAL_REF: RegExp;
    readForbidList(file: string): RegExp[];
    scanExport(pkgRoot: string, patterns: RegExp[]): string[];
}

const ROOT = path.join(__dirname, '..');
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8');

/**
 * The names that must never be published are kept in a private list outside this repository, so this test does not
 * publish them itself. AXYOME_LITE_FORBIDDEN_FILE names that list; without it, the list next to the private source
 * tree is used when present; otherwise (the public repository) the name check is skipped.
 */
const DEFAULT_LIST = path.join(ROOT, '..', '..', 'scripts', 'public-forbidden-names.txt');
const FORBIDDEN_FILE = process.env.AXYOME_LITE_FORBIDDEN_FILE || (fs.existsSync(DEFAULT_LIST) ? DEFAULT_LIST : '');

let m: ExportModule;
beforeAll(async () => {
    m = (await import(pathToFileURL(path.join(ROOT, 'scripts', 'export-public.mjs')).href)) as ExportModule;
});

describe('public text', () => {
    it.skipIf(!FORBIDDEN_FILE)('T-1 no private name in any published file', () => {
        const patterns = m.readForbidList(FORBIDDEN_FILE);
        expect(patterns.length).toBeGreaterThan(0);
        expect(m.scanExport(ROOT, patterns)).toEqual([]);
    });

    it('T-1b the licence is MIT', () => {
        expect(read('LICENSE')).toMatch(/^MIT License/);
    });

    it('T-2 README claims match the product', () => {
        const t = read('README.md');
        expect(t).toContain('https://marketplace.visualstudio.com/items?itemName=axyome-ai.axyome-ai-xm');
        // 0.3.0: the Usage tab reads Copilot credits where Copilot recorded them, and says which chats lack them.
        // The README itself still states no dollar figure (the check below); the tab shows GitHub's rate.
        expect(t).toMatch(/Copilot credits/);
        expect(t).not.toMatch(/Copilot does not record tokens/i);
        // Lite does not search chat text (that is Axyome XM) and never states a price or a cost figure.
        expect(t).not.toMatch(/Axyome Lite (searches|lets you search)/i);
        expect(t).not.toMatch(/\$\s?\d/);
    });

    it('T-3 manifest: engine floor, publisher, licence, no runtime deps', () => {
        const pkg = JSON.parse(read('package.json')) as { engines: { vscode: string }; publisher: string; license: string; name: string; keywords: string[]; displayName: string };
        expect(pkg.engines.vscode).toBe('^1.90.0');
        // LT-1/LT-2 (0.5.2): the listing title holds two search phrases, the brand last.
        expect(pkg.displayName).toBe('Claude Code History & Codex Usage \u2014 Axyome Lite');
        const at = (phrase: string): number => pkg.displayName.indexOf(phrase);
        for (const phrase of ['Claude Code History', 'Codex Usage']) { expect(at(phrase)).toBeGreaterThanOrEqual(0); expect(at(phrase)).toBeLessThan(at('Axyome Lite')); }
        expect(pkg.displayName.length).toBeLessThanOrEqual(47);
        // LT-3: the other search phrases are not in the title, so the keywords keep them.
        for (const k of ['claude code usage', 'copilot usage', 'codex usage', 'chat history', 'copilot chat history', 'claude code history']) { expect(pkg.keywords).toContain(k); }
        expect(pkg.publisher).toBe('axyome-ai');
        expect(pkg.license).toBe('MIT');
        expect(pkg.name).toBe('axyome-lite');
        expect(pkg.keywords.length).toBeLessThanOrEqual(30);
    });

    it('T-4 no internal process reference in any published file', () => {
        expect(m.scanExport(ROOT, [m.INTERNAL_REF])).toEqual([]);
    });
});

describe('public text: dashboard (0.4.0)', () => {
    it('T-2c the README opens on the dashboard and states what the status bar, the card and the cache hold', () => {
        const t = read('README.md');
        const hero = 'Your AI coding dashboard for Copilot, Claude Code and Codex: usage, credits, limits and every chat. Local only: no account, no network.';
        expect(t.indexOf(hero)).toBeGreaterThan(-1);
        // The first image under the title is the Home tab.
        expect(t.match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1]).toBe('docs/images/09-dashboard-home.png');
        // Every setting of the manifest is in the Settings table, and the table names no setting the manifest lacks.
        const pkg = JSON.parse(read('package.json')) as { contributes: { configuration: { properties: Record<string, unknown> } } };
        const settings = t.slice(t.indexOf('## Settings'), t.indexOf('\n## ', t.indexOf('## Settings') + 5));
        const listed = [...settings.matchAll(/^\| `(axyomeLite\.[\w.]+)`/gm)].map((m) => m[1]).sort();
        expect(listed).toEqual(Object.keys(pkg.contributes.configuration.properties).sort());
        // The share card's privacy promise, and the cache's: edited-file paths are said, chat text is not kept.
        expect(t).toMatch(/never shows\s+a file path, a chat title, a project, a model or a name/);
        expect(t).toMatch(/paths of the files your assistants edited[^.]*never chat text/);
        expect(t).toMatch(/every 5 minutes \(every 15 with the cache off\)/);
        // The demo video, under the hero image (its ID as uploaded on 10 Dec 2026).
        expect(t).toContain('[Watch the 2-minute demo](https://www.youtube.com/watch?v=b8NZevLmKl4)');
    });

    it('SV-T9 the README says where the dashboard lives: its own sidebar, from the activity-bar icon', () => {
        const t = read('README.md');
        const at = t.indexOf('## Your AI coding dashboard');
        const section = t.slice(at, t.indexOf('\n## ', at + 5));
        expect(section).toMatch(/Click the Axyome Lite icon in the activity bar \(the bar of icons at the far left of VS Code\)/);
        expect(section).toMatch(/The dashboard opens in its own sidebar; for more room, drag\s+it to the bottom panel or the secondary side bar\./);
        // The dashboard's Chats tab is the way to browse (0.4.4); there is no Chats view any more (0.4.5).
        expect(t).toMatch(/The dashboard's \*\*Chats\*\* tab lists every chat, newest first, grouped by day/);
        // 0.4.5: one view, the dashboard; its title bar has a chat button for the Chats tab.
        expect(t).toMatch(/The chat button at the top of the dashboard opens the tab from anywhere/);
        expect(t).not.toMatch(/Chats\*\* view|openChatIn/);
        expect(t).not.toMatch(/Explorer/);
        // The manifest agrees with the text.
        const pkg = JSON.parse(read('package.json')) as { version: string; contributes: { viewsContainers: { activitybar: { title: string }[] } } };
        expect(pkg.contributes.viewsContainers.activitybar[0].title).toBe(`Axyome Lite v${pkg.version}`); // 0.4.5, as Axyome XM
        expect(m.scanExport(ROOT, [m.INTERNAL_REF])).toEqual([]);
    });
});

describe('public text: wrapped', () => {
    it('T-2b the README presents the wrapped command, and its Wrapped section never pairs Copilot with tokens', () => {
        const t = read('README.md');
        expect(t).toContain('npx axyome-lite wrapped');
        const at = t.indexOf('## Your AI coding year');
        expect(at).toBeGreaterThan(-1);
        const section = t.slice(at, t.indexOf('\n## ', at + 5));
        expect(section).toContain('docs/tutorials/ai-coding-wrapped.md');
        expect(section).not.toMatch(/Copilot[^.]{0,40}token/i);
        expect(section).toMatch(/never a path, a chat title, a project or a name/);
    });
});

/** 0.5.6: the docs describe this version, and every picture they show exists. */
describe('public text: docs match 0.5.6', () => {
    const docs = (): Array<[string, string]> => {
        const out: Array<[string, string]> = [['README.md', read('README.md')]];
        const walk = (dir: string): void => {
            for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
                const rel = `${dir}/${e.name}`;
                if (e.isDirectory()) { walk(rel); } else if (e.name.endsWith('.md')) { out.push([rel, read(rel)]); }
            }
        };
        walk('docs');
        return out;
    };

    it('PS3-1 no removed view or tab is named, and the FAQ covers agent-host chats, the status line and Ask Copilot', () => {
        for (const [file, t] of docs()) {
            expect(t, file).not.toMatch(/Chats\*\* section|Usage tab|the Chats view|keeps no database, cache or log|Axyome XM tip/);
        }
        const faq = read('docs/faq.md');
        expect(faq).toContain('.copilot/session-state');
        expect(faq).toContain('axyome-statusline');
        expect(faq).toContain('#liteUsage');
        const install = read('docs/install.md');
        expect(install).toContain('npm install -g axyome-statusline');
        expect(install).toMatch(/VS Code 1\.95 or later/);
    });

    it('PS3-2 every picture the README and the docs show exists, and every picture in docs/images is shown', () => {
        const shown = new Set<string>();
        for (const [file, t] of docs()) {
            for (const m of t.matchAll(/\]\(((?:\.\.\/)*(?:docs\/)?images\/[\w.-]+\.png)\)/g)) {
                const target = path.normalize(path.join(path.dirname(file), m[1]));
                expect(fs.existsSync(path.join(ROOT, target)), `${file} -> ${m[1]}`).toBe(true);
                shown.add(path.basename(target));
            }
        }
        expect(fs.readdirSync(path.join(ROOT, 'docs', 'images')).filter((f) => f.endsWith('.png')).sort()).toEqual([...shown].sort());
    });
});
