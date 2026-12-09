/**
 * The way to Axyome XM inside the dashboard (F-1, F-2): one short line where Lite stops, and the Where tab's
 * "Axyome Lite and Axyome XM" panel. Only ever on a click, never a notification; at most one line per pane. The
 * claims about XM are the ones Lite's README and FAQ already publish; no plan or price is named here.
 */
import type { WebviewMessage } from '../vscode/chats-protocol';
import { el } from './md-dom';

type Post = (m: WebviewMessage) => void;

/** The places that carry an XM line, and what XM does there. */
export const XM_LINES = {
    files: 'Replay any coding day, with its code changes and git history',
    retention: 'Record your Copilot, Claude Code and Codex sessions as they happen',
    ai: 'Give Copilot and Claude Code a memory of what you actually did',
} as const;

/** One line: "<what XM does>: Axyome XM", or "…: open Axyome XM" when it is installed. Posts `xm`. */
export function xmLine(doc: Document, text: string, installed: boolean, post: Post): HTMLElement {
    const p = el(doc, 'p', 'xm-line');
    const b = el(doc, 'button', 'link-button xm-link', `${text}: ${installed ? 'open Axyome XM' : 'Axyome XM'}`);
    b.type = 'button';
    b.title = installed ? 'Open Axyome XM' : 'Axyome XM on the Visual Studio Marketplace';
    b.addEventListener('click', () => post({ command: 'xm' }));
    p.appendChild(b);
    return p;
}

const LITE_DOES = [
    'Finds, opens and exports your Copilot, Claude Code and Codex chats',
    'Shows your AI usage from your chat files: this dashboard and the status bar',
    'Free and open source (MIT); local only: no account, no network',
];
const XM_ADDS = [
    'Records your Copilot, Claude Code and Codex sessions',
    'Searches every chat',
    'Replays any coding day',
    'Shows your AI usage per model and per hour',
    'Gives Copilot and Claude Code a memory of what you actually did',
];

/** F-2: what each one does, side by side, with one button to XM. */
export function renderLiteAndXm(doc: Document, installed: boolean, post: Post): HTMLElement {
    const c = el(doc, 'section', 'card lite-xm');
    c.appendChild(el(doc, 'h3', undefined, 'Axyome Lite and Axyome XM'));
    const cols = el(doc, 'div', 'lite-xm-cols');
    const col = (title: string, items: readonly string[]): HTMLElement => {
        const d = el(doc, 'div');
        d.appendChild(el(doc, 'h4', undefined, title));
        const ul = el(doc, 'ul');
        for (const t of items) { ul.appendChild(el(doc, 'li', undefined, t)); }
        d.appendChild(ul);
        return d;
    };
    cols.appendChild(col('Axyome Lite (this extension)', LITE_DOES));
    cols.appendChild(col('Axyome XM adds', XM_ADDS));
    c.appendChild(cols);
    const b = el(doc, 'button', 'action', installed ? 'Open Axyome XM' : 'Axyome XM on the Marketplace');
    b.type = 'button';
    b.addEventListener('click', () => post({ command: 'xm' }));
    c.appendChild(b);
    return c;
}
