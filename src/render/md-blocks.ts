/**
 * A small Markdown parser for reading chats: text in, a tree of plain data out.
 *
 * There is no HTML node type, so raw HTML in a chat stays text. The tree is rendered with DOM APIs and textContent only
 * (src/webview/md-dom.ts), and the host uses the same parser to find the exact text of a code block for "Copy".
 *
 * Supported: ATX headings, paragraphs (single newlines kept as line breaks), fenced code (``` ~~~, 4+ backticks),
 * nested lists, task items, nested quotes, GFM tables, thematic breaks; inline code, bold, italic, strikethrough,
 * links, <autolinks>, bare http(s) links, images (kept as alt + url, never loaded).
 * Not supported (left as text): raw HTML, setext headings, indented code, footnotes, reference links, math.
 */

export type Inline =
    | { t: 'text'; s: string }
    | { t: 'code'; s: string }
    | { t: 'strong'; c: Inline[] }
    | { t: 'em'; c: Inline[] }
    | { t: 'del'; c: Inline[] }
    | { t: 'link'; url: string; c: Inline[] }
    | { t: 'image'; alt: string; url: string }
    | { t: 'br' };

export type Align = 'left' | 'center' | 'right' | null;

export interface ListItem { task: boolean | null; blocks: Block[] }

export type Block =
    | { t: 'heading'; level: number; c: Inline[] }
    | { t: 'para'; c: Inline[] }
    | { t: 'code'; lang: string; s: string }
    | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
    | { t: 'quote'; blocks: Block[] }
    | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
    | { t: 'hr' }
    | { t: 'text'; s: string };

/** At most this many blocks per text; the rest is kept as one text block. */
export const MAX_BLOCKS = 5000;
/** Lists and quotes nest at most this deep; deeper content is kept as text. */
export const MAX_DEPTH = 8;
const MAX_INLINE_DEPTH = 8;

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)(.*)$/;
const DELIM_ROW = /^ *\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;

interface Budget { blocks: number }

const isBlank = (l: string): boolean => l.trim() === '';

function startsBlock(line: string): boolean {
    return FENCE.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || ITEM.test(line);
}

/** Cells of one table row: outer pipes dropped, `\|` kept as a literal pipe. */
function splitRow(line: string): string[] {
    let s = line.trim();
    if (s.startsWith('|')) { s = s.slice(1); }
    if (s.endsWith('|') && !s.endsWith('\\|')) { s = s.slice(0, -1); }
    const cells: string[] = [];
    let cur = '';
    for (let i = 0; i < s.length; i++) {
        if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
        if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
        cur += s[i];
    }
    cells.push(cur.trim());
    return cells;
}

function alignOf(cell: string): Align {
    const c = cell.trim();
    const l = c.startsWith(':');
    const r = c.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
}

function itemIndent(m: RegExpMatchArray): number {
    const spaces = m[3].length;
    // A marker followed by 5+ spaces (or nothing) starts content one space after the marker.
    return m[1].length + m[2].length + (spaces === 0 || spaces > 4 ? 1 : spaces);
}

function parseLines(lines: string[], depth: number, budget: Budget): Block[] {
    const out: Block[] = [];
    let i = 0;
    const push = (b: Block): void => { out.push(b); budget.blocks++; };
    while (i < lines.length) {
        if (budget.blocks >= MAX_BLOCKS) {
            const rest = lines.slice(i).join('\n');
            if (rest.trim()) { out.push({ t: 'text', s: rest }); }
            break;
        }
        const line = lines[i];
        if (isBlank(line)) { i++; continue; }

        const fence = line.match(FENCE);
        if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
            const marker = fence[1];
            const lang = fence[2].trim().split(/\s+/)[0] ?? '';
            const body: string[] = [];
            i++;
            const close = new RegExp(`^ {0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}[ \\t]*$`);
            while (i < lines.length && !close.test(lines[i])) { body.push(lines[i]); i++; }
            i++; // the closing fence (or past the end when the fence is never closed)
            push({ t: 'code', lang, s: body.join('\n') });
            continue;
        }

        const heading = line.match(HEADING);
        if (heading) { push({ t: 'heading', level: heading[1].length, c: parseInline(heading[2] ?? '') }); i++; continue; }

        if (HR.test(line)) { push({ t: 'hr' }); i++; continue; }

        if (QUOTE.test(line)) {
            const inner: string[] = [];
            while (i < lines.length && QUOTE.test(lines[i])) { inner.push((lines[i].match(QUOTE) as RegExpMatchArray)[1]); i++; }
            if (depth >= MAX_DEPTH) { push({ t: 'text', s: inner.join('\n') }); } else { push({ t: 'quote', blocks: parseLines(inner, depth + 1, budget) }); }
            continue;
        }

        const item = line.match(ITEM);
        if (item) {
            const ordered = /\d/.test(item[2]);
            const kind = ordered ? item[2].slice(-1) : item[2];
            const start = ordered ? parseInt(item[2], 10) : 1;
            const items: ListItem[] = [];
            const raw: string[][] = [];
            while (i < lines.length) {
                const m = lines[i].match(ITEM);
                if (!m) { break; }
                const mk = /\d/.test(m[2]) ? m[2].slice(-1) : m[2];
                if (mk !== kind || /\d/.test(m[2]) !== ordered) { break; }
                const indent = itemIndent(m);
                const body = [m[4]];
                i++;
                let blankRun = false;
                while (i < lines.length) {
                    const l = lines[i];
                    if (isBlank(l)) { body.push(''); blankRun = true; i++; continue; }
                    const lead = l.length - l.trimStart().length;
                    if (lead >= indent) { body.push(l.slice(indent)); blankRun = false; i++; continue; }
                    // Lazy continuation of a paragraph line, only right after text.
                    if (!blankRun && !startsBlock(l) && !isBlank(body[body.length - 1])) { body.push(l.trim()); i++; continue; }
                    break;
                }
                while (body.length && isBlank(body[body.length - 1])) { body.pop(); }
                raw.push(body);
                if (blankRun && i < lines.length && !ITEM.test(lines[i])) { break; }
            }
            for (const body of raw) {
                let task: boolean | null = null;
                const tm = body[0].match(/^\[([ xX])\][ \t]+(.*)$/);
                if (tm) { task = tm[1] !== ' '; body[0] = tm[2]; }
                const blocks = depth >= MAX_DEPTH ? [{ t: 'text', s: body.join('\n') } as Block] : parseLines(body, depth + 1, budget);
                items.push({ task, blocks });
            }
            push({ t: 'list', ordered, start, items });
            continue;
        }

        if (line.includes('|') && i + 1 < lines.length && DELIM_ROW.test(lines[i + 1]) && lines[i + 1].includes('-')) {
            const head = splitRow(line);
            const delims = splitRow(lines[i + 1]);
            if (delims.length === head.length) {
                const align = delims.map(alignOf);
                i += 2;
                const rows: Inline[][][] = [];
                while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
                    const cells = splitRow(lines[i]);
                    const row: Inline[][] = [];
                    for (let k = 0; k < head.length; k++) { row.push(parseInline(cells[k] ?? '')); }
                    rows.push(row);
                    i++;
                }
                push({ t: 'table', align, head: head.map((h) => parseInline(h)), rows });
                continue;
            }
        }

        const para: string[] = [line.trim()];
        i++;
        while (i < lines.length && !isBlank(lines[i]) && !startsBlock(lines[i])
            && !(lines[i].includes('|') && i + 1 < lines.length && DELIM_ROW.test(lines[i + 1]))) {
            para.push(lines[i].trim());
            i++;
        }
        push({ t: 'para', c: parseInline(para.join('\n')) });
    }
    return out;
}

/** Parses Markdown text into blocks. Never throws; unsupported syntax stays text. */
export function parseMarkdown(text: string): Block[] {
    return parseLines(text.replace(/\r\n?/g, '\n').split('\n'), 0, { blocks: 0 });
}

const PUNCT = /[!-/:-@[-`{-~]/;
const TRAILING = /[.,:;!?'"*_~]+$/;

/** Inline parse. Searches for closers are cached per delimiter, so a text full of unmatched `*` stays linear. */
export function parseInline(src: string, depth = 0): Inline[] {
    const out: Inline[] = [];
    let text = '';
    const flush = (): void => { if (text) { out.push({ t: 'text', s: text }); text = ''; } };
    const noCloser = new Map<string, number>();
    const findCloser = (delim: string, from: number): number => {
        const known = noCloser.get(delim);
        if (known !== undefined && from >= known) { return -1; }
        let j = src.indexOf(delim, from);
        while (j !== -1 && /\s/.test(src[j - 1] ?? ' ')) { j = src.indexOf(delim, j + 1); }
        if (j === -1) { noCloser.set(delim, Math.min(known ?? Infinity, from)); }
        return j;
    };
    const nested = (s: string): Inline[] => (depth >= MAX_INLINE_DEPTH ? [{ t: 'text', s }] : parseInline(s, depth + 1));

    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (ch === '\\' && i + 1 < src.length && PUNCT.test(src[i + 1])) { text += src[i + 1]; i += 2; continue; }
        if (ch === '\n') { flush(); out.push({ t: 'br' }); i++; continue; }
        if (ch === '`') {
            let n = 1;
            while (src[i + n] === '`') { n++; }
            const run = '`'.repeat(n);
            let j = src.indexOf(run, i + n);
            while (j !== -1 && src[j + n] === '`') { j = src.indexOf(run, j + n + 1); }
            if (j !== -1) {
                let code = src.slice(i + n, j).replace(/\n/g, ' ');
                if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ')) { code = code.slice(1, -1); }
                flush();
                out.push({ t: 'code', s: code });
                i = j + n;
                continue;
            }
            text += run;
            i += n;
            continue;
        }
        if ((ch === '!' && src[i + 1] === '[') || ch === '[') {
            const img = ch === '!';
            const open = img ? i + 1 : i;
            const link = matchLink(src, open);
            if (link) {
                flush();
                if (img) { out.push({ t: 'image', alt: link.label, url: link.url }); } else { out.push({ t: 'link', url: link.url, c: nested(link.label) }); }
                i = link.end;
                continue;
            }
        }
        if (ch === '<') {
            const m = src.slice(i).match(/^<((?:https?:\/\/|mailto:)[^\s<>]+)>/i);
            if (m) { flush(); out.push({ t: 'link', url: m[1], c: [{ t: 'text', s: m[1].replace(/^mailto:/i, '') }] }); i += m[0].length; continue; }
        }
        if ((ch === 'h' || ch === 'H') && !/[A-Za-z0-9]/.test(src[i - 1] ?? ' ')) {
            const m = src.slice(i, i + 2048).match(/^https?:\/\/[^\s<]+/i);
            if (m) {
                let url = m[0].replace(TRAILING, '');
                // Drop a closing parenthesis that has no opening one inside the URL.
                while (url.endsWith(')') && (url.match(/\(/g) ?? []).length < (url.match(/\)/g) ?? []).length) { url = url.slice(0, -1); }
                if (url.length > 8) { flush(); out.push({ t: 'link', url, c: [{ t: 'text', s: url }] }); i += url.length; continue; }
            }
        }
        if (ch === '~' && src[i + 1] === '~' && src[i + 2] && !/\s/.test(src[i + 2])) {
            const j = findCloser('~~', i + 2);
            if (j > i + 2) { flush(); out.push({ t: 'del', c: nested(src.slice(i + 2, j)) }); i = j + 2; continue; }
        }
        if (ch === '*' || ch === '_') {
            const double = src[i + 1] === ch;
            const delim = double ? ch + ch : ch;
            const after = src[i + delim.length];
            const wordBefore = /[A-Za-z0-9]/.test(src[i - 1] ?? ' ');
            if (after && !/\s/.test(after) && !(ch === '_' && wordBefore)) {
                const j = findCloser(delim, i + delim.length);
                const wordAfter = /[A-Za-z0-9]/.test(src[j + delim.length] ?? ' ');
                // A single `*` does not close on the first half of a `**`.
                if (j !== -1 && !(ch === '_' && wordAfter) && !(!double && src[j + 1] === ch)) {
                    const inner = src.slice(i + delim.length, j);
                    if (inner) {
                        flush();
                        out.push(double ? { t: 'strong', c: nested(inner) } : { t: 'em', c: nested(inner) });
                        i = j + delim.length;
                        continue;
                    }
                }
            }
            text += delim;
            i += delim.length;
            continue;
        }
        text += ch;
        i++;
    }
    flush();
    return out;
}

/** `[label](url "title")` starting at `open` (the `[`), or null. */
function matchLink(src: string, open: number): { label: string; url: string; end: number } | null {
    let depth = 0;
    let j = open;
    for (; j < src.length && j < open + 4096; j++) {
        if (src[j] === '\\') { j++; continue; }
        if (src[j] === '[') { depth++; } else if (src[j] === ']') { depth--; if (depth === 0) { break; } } else if (src[j] === '\n' && src[j + 1] === '\n') { return null; }
    }
    if (depth !== 0 || src[j + 1] !== '(') { return null; }
    const m = src.slice(j + 2, j + 2 + 4096).match(/^[ \t]*(<[^<>\n]*>|[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'))?[ \t]*\)/);
    if (!m) { return null; }
    const url = m[1].startsWith('<') ? m[1].slice(1, -1) : m[1];
    return { label: src.slice(open + 1, j), url, end: j + 2 + m[0].length };
}

/** The text of the `n`-th code block (0-based, document order, nested ones included), or undefined. */
export function codeBlockText(text: string, n: number): string | undefined {
    const found: string[] = [];
    const walk = (blocks: Block[]): void => {
        for (const b of blocks) {
            if (found.length > n) { return; }
            if (b.t === 'code') { found.push(b.s); } else if (b.t === 'quote') { walk(b.blocks); } else if (b.t === 'list') { for (const it of b.items) { walk(it.blocks); } }
        }
    };
    walk(parseMarkdown(text));
    return found[n];
}
