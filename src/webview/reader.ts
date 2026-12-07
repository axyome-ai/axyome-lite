/**
 * The reader: one chat, its actions, and its turns rendered from Markdown. Pages of turns arrive from the extension;
 * "Show next turns" asks for the next one.
 */
import { ASSISTANT_LABEL } from '../model';
import { parseMarkdown } from '../render/md-blocks';
import type { ChatPage, WebviewMessage } from '../vscode/chats-protocol';
import { el, renderBlocks } from './md-dom';
import { renderProgress } from './progress';

/** A chat this large shows a bar while it opens (PB-6); set from timings on a large chat history. */
export const OPEN_BAR_BYTES = 25 * 1024 * 1024;
/** No bar before this: a chat that opens sooner never flashes one. */
export const OPEN_BAR_DELAY_MS = 300;

export interface Reader {
    readonly el: HTMLElement;
    readonly openId: string | undefined;
    render(page: ChatPage): void;
    error(id: string, message: string): void;
    /** `size`: the chat file's size; at OPEN_BAR_BYTES or more a bar shows after OPEN_BAR_DELAY_MS. */
    loading(id: string, size?: number): void;
    clear(): void;
}

function formatSize(n: number): string {
    if (n >= 1024 * 1024) { return `${(n / (1024 * 1024)).toFixed(1)} MB`; }
    if (n >= 1024) { return `${Math.round(n / 1024)} KB`; }
    return `${n} B`;
}

function formatDate(iso: string | undefined): string {
    if (!iso) { return ''; }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) { return ''; }
    const p = (x: number): string => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function createReader(doc: Document, post: (m: WebviewMessage) => void, onBack: () => void): Reader {
    const root = el(doc, 'div', 'reader');
    root.setAttribute('aria-live', 'polite');
    let openId: string | undefined;
    let turnsBox: HTMLElement | undefined;
    let moreBtn: HTMLButtonElement | undefined;
    let barTimer: ReturnType<typeof setTimeout> | undefined;
    const stopBar = (): void => { if (barTimer !== undefined) { clearTimeout(barTimer); barTimer = undefined; } };

    const placeholder = (text: string): void => {
        stopBar();
        root.textContent = '';
        root.appendChild(el(doc, 'p', 'reader-empty', text));
    };
    placeholder('Pick a chat on the left to read it here.');

    const button = (label: string, msg: WebviewMessage, title?: string): HTMLButtonElement => {
        const b = el(doc, 'button', 'action', label);
        b.type = 'button';
        if (title) { b.title = title; }
        b.addEventListener('click', () => post(msg));
        return b;
    };

    function header(page: ChatPage): void {
        stopBar();
        root.textContent = '';
        const head = el(doc, 'div', 'reader-head');
        const back = el(doc, 'button', 'back', '← Chats');
        back.type = 'button';
        back.addEventListener('click', onBack);
        head.appendChild(back);
        head.appendChild(el(doc, 'h2', 'reader-title', page.title));
        const meta = [ASSISTANT_LABEL[page.assistant], page.project, formatDate(page.startedAt), `${page.total} turns`, formatSize(page.size)].filter(Boolean).join(' · ');
        head.appendChild(el(doc, 'div', 'reader-meta', meta));
        const actions = el(doc, 'div', 'actions');
        actions.appendChild(button('Export…', { command: 'export', id: page.id }, 'Save this chat as a Markdown file'));
        actions.appendChild(button('Copy', { command: 'copy', id: page.id }, 'Copy this chat as Markdown'));
        actions.appendChild(button('Open as Markdown source', { command: 'source', id: page.id }));
        actions.appendChild(button('Open as preview', { command: 'preview', id: page.id }));
        actions.appendChild(button('Search all chats → Axyome XM', { command: 'xm' }, 'Search inside every chat with Axyome XM'));
        head.appendChild(actions);
        root.appendChild(head);
        turnsBox = el(doc, 'div', 'turns');
        root.appendChild(turnsBox);
    }

    function render(page: ChatPage): void {
        if (page.from === 0 || page.id !== openId || !turnsBox) { header(page); }
        openId = page.id;
        moreBtn?.remove();
        const box = turnsBox as HTMLElement;
        if (page.total === 0) { box.appendChild(el(doc, 'p', 'reader-empty', 'This chat has no messages.')); }
        page.turns.forEach((t, k) => {
            const index = page.from + k;
            const sec = el(doc, 'section', `turn ${t.role}`);
            const label = el(doc, 'div', 'turn-label', t.role === 'user' ? 'YOU' : 'ASSISTANT');
            const when = formatDate(t.at);
            if (when) { label.appendChild(el(doc, 'span', 'turn-time', ` ${when}`)); }
            sec.appendChild(label);
            const body = el(doc, 'div', 'turn-body');
            body.appendChild(renderBlocks(doc, parseMarkdown(t.text), {
                onCopyCode: (block) => post({ command: 'copyCode', id: page.id, turn: index, block }),
                onLink: (url) => post({ command: 'openLink', url }),
            }));
            sec.appendChild(body);
            if (t.tools && t.tools.length) {
                const d = el(doc, 'details', 'tools');
                const names = [...new Set(t.tools.map((x) => x.split(/[\s:(]/)[0]))].slice(0, 6).join(', ');
                d.appendChild(el(doc, 'summary', undefined, `${t.tools.length} tool call${t.tools.length === 1 ? '' : 's'} (${names})`));
                const ul = el(doc, 'ul');
                for (const x of t.tools) { ul.appendChild(el(doc, 'li', undefined, x)); }
                d.appendChild(ul);
                sec.appendChild(d);
            }
            box.appendChild(sec);
        });
        if (page.more) {
            const next = page.from + page.turns.length;
            moreBtn = el(doc, 'button', 'more', `Show next turns (${next} of ${page.total} shown)`);
            moreBtn.type = 'button';
            moreBtn.addEventListener('click', () => post({ command: 'open', id: page.id, fromTurn: next }));
            box.appendChild(moreBtn);
        } else {
            moreBtn = undefined;
        }
    }

    return {
        el: root,
        get openId() { return openId; },
        render,
        error(id: string, message: string): void { openId = id; placeholder(message); },
        loading(id: string, size?: number): void {
            openId = id;
            placeholder('Opening…');
            turnsBox = undefined;
            if (size !== undefined && size >= OPEN_BAR_BYTES) {
                barTimer = setTimeout(() => {
                    barTimer = undefined;
                    if (openId !== id) { return; }
                    root.textContent = '';
                    root.appendChild(renderProgress(doc, undefined, { label: `Opening a ${formatSize(size)} chat…` }));
                }, OPEN_BAR_DELAY_MS);
            }
        },
        clear(): void { openId = undefined; turnsBox = undefined; placeholder('Pick a chat on the left to read it here.'); },
    };
}
