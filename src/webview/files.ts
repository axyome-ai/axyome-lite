/**
 * AI › Files (LD-6): the files the assistants edited most in the period. A file inside an open workspace folder is
 * a button that asks the extension to open it by its index in the extension's own list (never by path); any other
 * file is plain text. Paths are text, never markup.
 */
import type { UsageView, WebviewMessage } from '../vscode/chats-protocol';
import { el } from './md-dom';
import { XM_LINES, xmLine } from './xm';

export function renderFilesTouched(doc: Document, files: UsageView['topFiles'], post: (m: WebviewMessage) => void, xmInstalled = false): HTMLElement {
    const c = el(doc, 'section', 'card files-touched');
    c.appendChild(el(doc, 'h3', undefined, 'Files touched by AI'));
    if (!files.length) {
        c.appendChild(el(doc, 'p', 'note', 'No file edit recorded in this period.'));
        c.appendChild(xmLine(doc, XM_LINES.files, xmInstalled, post));
        return c;
    }
    const t = el(doc, 'table', 'usage-table');
    const head = el(doc, 'tr');
    for (const h of ['File', 'Edits', 'Chats']) { head.appendChild(el(doc, 'th', undefined, h)); }
    const thead = el(doc, 'thead');
    thead.appendChild(head);
    t.appendChild(thead);
    const body = el(doc, 'tbody');
    // Sorted by the host (edits, then chats); kept in that order so a row's position is its index.
    files.forEach((f, index) => {
        const tr = el(doc, 'tr');
        const td = el(doc, 'td', 'file-cell');
        if (f.inWorkspace) {
            const b = el(doc, 'button', 'link-button file-open', f.path);
            b.type = 'button';
            b.title = 'Open this file';
            b.addEventListener('click', () => post({ command: 'openFile', index }));
            td.appendChild(b);
        } else {
            td.appendChild(el(doc, 'span', 'file-outside', f.path));
            td.title = 'Outside the open folders: not opened from here';
        }
        tr.appendChild(td);
        tr.appendChild(el(doc, 'td', undefined, f.edits.toLocaleString('en-US')));
        tr.appendChild(el(doc, 'td', undefined, f.chats.toLocaleString('en-US')));
        body.appendChild(tr);
    });
    t.appendChild(body);
    c.appendChild(t);
    c.appendChild(el(doc, 'p', 'note', 'Edits recorded in the chat files: Claude Code Edit, Write, MultiEdit and NotebookEdit calls; Codex patches; Copilot edit groups (one per request and file). Counts only; no file content is read.'));
    c.appendChild(xmLine(doc, XM_LINES.files, xmInstalled, post));
    return c;
}
