/**
 * Markdown blocks → DOM nodes, for the Chats panel page.
 * Every piece of chat text is set with textContent. No HTML string is ever parsed, so a chat cannot add elements,
 * attributes or scripts to the page. Links have no href: a click asks the extension, which opens only web and mail links.
 * Images are never loaded; their alt text is shown.
 */
import type { Block, Inline } from '../render/md-blocks';

export function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = doc.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
}

export interface RenderContext {
    /** Called with the 0-based index of the code block (document order) whose Copy button was pressed. */
    onCopyCode?(index: number): void;
    onLink?(url: string): void;
}

interface State { ctx: RenderContext; code: number }

function inline(doc: Document, nodes: Inline[], parent: Node, st: State): void {
    for (const n of nodes) {
        switch (n.t) {
            case 'text': parent.appendChild(doc.createTextNode(n.s)); break;
            case 'br': parent.appendChild(doc.createElement('br')); break;
            case 'code': parent.appendChild(el(doc, 'code', 'md-code', n.s)); break;
            case 'strong': { const e = el(doc, 'strong'); inline(doc, n.c, e, st); parent.appendChild(e); break; }
            case 'em': { const e = el(doc, 'em'); inline(doc, n.c, e, st); parent.appendChild(e); break; }
            case 'del': { const e = el(doc, 'del'); inline(doc, n.c, e, st); parent.appendChild(e); break; }
            case 'image': {
                const e = el(doc, 'span', 'md-image', `[image: ${n.alt || 'no description'}]`);
                e.title = n.url;
                parent.appendChild(e);
                break;
            }
            case 'link': {
                const a = el(doc, 'a', 'md-link');
                a.title = n.url;
                a.tabIndex = 0;
                a.setAttribute('role', 'link');
                inline(doc, n.c, a, st);
                const url = n.url;
                const go = (ev: Event): void => { ev.preventDefault(); st.ctx.onLink?.(url); };
                a.addEventListener('click', go);
                a.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') { go(ev); } });
                parent.appendChild(a);
                break;
            }
        }
    }
}

function blocks(doc: Document, list: Block[], parent: Node, st: State): void {
    for (const b of list) {
        switch (b.t) {
            case 'heading': {
                const e = el(doc, `h${Math.min(Math.max(b.level, 1), 6)}` as 'h1', 'md-h');
                inline(doc, b.c, e, st);
                parent.appendChild(e);
                break;
            }
            case 'para': { const e = el(doc, 'p'); inline(doc, b.c, e, st); parent.appendChild(e); break; }
            case 'text': parent.appendChild(el(doc, 'p', 'md-rest', b.s)); break;
            case 'hr': parent.appendChild(el(doc, 'hr')); break;
            case 'quote': { const e = el(doc, 'blockquote'); blocks(doc, b.blocks, e, st); parent.appendChild(e); break; }
            case 'code': {
                const index = st.code++;
                const box = el(doc, 'div', 'md-pre');
                const head = el(doc, 'div', 'md-pre-head');
                head.appendChild(el(doc, 'span', 'md-lang', b.lang));
                const copy = el(doc, 'button', 'md-copy', 'Copy');
                copy.type = 'button';
                copy.addEventListener('click', () => st.ctx.onCopyCode?.(index));
                head.appendChild(copy);
                const pre = el(doc, 'pre');
                pre.appendChild(el(doc, 'code', undefined, b.s));
                box.appendChild(head);
                box.appendChild(pre);
                parent.appendChild(box);
                break;
            }
            case 'list': {
                const e = el(doc, b.ordered ? 'ol' : 'ul');
                if (b.ordered && b.start !== 1) { (e as HTMLOListElement).start = b.start; }
                for (const it of b.items) {
                    const li = el(doc, 'li');
                    if (it.task !== null) {
                        li.className = 'md-task';
                        li.appendChild(el(doc, 'span', 'md-check', it.task ? '☑ ' : '☐ '));
                    }
                    // A single paragraph item renders inline, as in a tight list.
                    if (it.blocks.length === 1 && it.blocks[0].t === 'para') { inline(doc, it.blocks[0].c, li, st); } else { blocks(doc, it.blocks, li, st); }
                    e.appendChild(li);
                }
                parent.appendChild(e);
                break;
            }
            case 'table': {
                const wrap = el(doc, 'div', 'md-table');
                const t = el(doc, 'table');
                const thead = el(doc, 'thead');
                const hr = el(doc, 'tr');
                b.head.forEach((c, k) => {
                    const th = el(doc, 'th', b.align[k] ? `al-${b.align[k]}` : undefined);
                    inline(doc, c, th, st);
                    hr.appendChild(th);
                });
                thead.appendChild(hr);
                t.appendChild(thead);
                const tbody = el(doc, 'tbody');
                for (const row of b.rows) {
                    const tr = el(doc, 'tr');
                    row.forEach((c, k) => {
                        const td = el(doc, 'td', b.align[k] ? `al-${b.align[k]}` : undefined);
                        inline(doc, c, td, st);
                        tr.appendChild(td);
                    });
                    tbody.appendChild(tr);
                }
                t.appendChild(tbody);
                wrap.appendChild(t);
                parent.appendChild(wrap);
                break;
            }
        }
    }
}

/** Renders parsed Markdown into a fragment. Code blocks are numbered in document order, as `codeBlockText` counts them. */
export function renderBlocks(doc: Document, list: Block[], ctx: RenderContext = {}): DocumentFragment {
    const frag = doc.createDocumentFragment();
    blocks(doc, list, frag, { ctx, code: 0 });
    return frag;
}
