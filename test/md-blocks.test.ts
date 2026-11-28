/** MD-P1…MD-P10 (parseMarkdown, codeBlockText) and PG-1, PG-2 (pageTurns). */
import { describe, expect, it } from 'vitest';
import { codeBlockText, MAX_BLOCKS, MAX_DEPTH, parseMarkdown, type Block, type Inline } from '../src/render/md-blocks';
import { PAGE_CHARS, pageTurns } from '../src/render/pages';

const text = (c: Inline[]): string => c.map((n) => (n.t === 'text' || n.t === 'code' ? n.s : n.t === 'br' ? '\n' : n.t === 'image' ? n.alt : text(n.c))).join('');

describe('parseMarkdown', () => {
    it('MD-P1 headings and paragraphs', () => {
        const b = parseMarkdown('# A\n\ntext\n## B');
        expect(b.map((x) => x.t)).toEqual(['heading', 'para', 'heading']);
        expect(b[0]).toMatchObject({ t: 'heading', level: 1 });
        expect(text((b[0] as Extract<Block, { t: 'heading' }>).c)).toBe('A');
        expect(text((b[1] as Extract<Block, { t: 'para' }>).c)).toBe('text');
        expect(b[2]).toMatchObject({ level: 2 });
    });

    it('MD-P2 fences: language, tildes, a 4-backtick fence holding a 3-backtick one', () => {
        const b = parseMarkdown('```ts\nconst a = 1;\n```\n~~~\nx\n~~~\n````\n```\ninner\n```\n````');
        const codes = b.filter((x): x is Extract<Block, { t: 'code' }> => x.t === 'code');
        expect(codes).toHaveLength(3);
        expect(codes.map((c) => c.lang)).toEqual(['ts', '', '']);
        expect(codes[0].s).toBe('const a = 1;');
        expect(codes[2].s).toBe('```\ninner\n```');
    });

    it('MD-P3 an unclosed fence runs to the end and loses no text', () => {
        const b = parseMarkdown('before\n```py\nline 1\nline 2');
        expect(b).toHaveLength(2);
        expect(b[1]).toEqual({ t: 'code', lang: 'py', s: 'line 1\nline 2' });
    });

    it('MD-P4 nested lists with 2- and 4-space indents; task items', () => {
        const b = parseMarkdown('- one\n  - one.a\n- two\n    1. deep\n- [ ] todo\n- [x] done');
        const list = b[0] as Extract<Block, { t: 'list' }>;
        expect(list).toMatchObject({ t: 'list', ordered: false });
        expect(list.items).toHaveLength(4);
        const nested = list.items[0].blocks.find((x) => x.t === 'list') as Extract<Block, { t: 'list' }>;
        expect(nested.items).toHaveLength(1);
        const deep = list.items[1].blocks.find((x) => x.t === 'list') as Extract<Block, { t: 'list' }>;
        expect(deep).toMatchObject({ ordered: true, start: 1 });
        expect(list.items[2].task).toBe(false);
        expect(list.items[3].task).toBe(true);
        expect(list.items[0].task).toBeNull();
    });

    it('MD-P5 a GFM table with 3 alignments; a short row is padded', () => {
        const b = parseMarkdown('| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n| x |');
        const t = b[0] as Extract<Block, { t: 'table' }>;
        expect(t.t).toBe('table');
        expect(t.align).toEqual(['left', 'center', 'right']);
        expect(t.head.map(text)).toEqual(['a', 'b', 'c']);
        expect(t.rows).toHaveLength(2);
        expect(t.rows[1].map(text)).toEqual(['x', '', '']);
    });

    it('MD-P6 inline code, bold, italic, strike, links and autolinks', () => {
        const p = (parseMarkdown('`a*b*` **b** _i_ ~~s~~ [t](https://x) <https://y> see https://z.example/p.')[0] as Extract<Block, { t: 'para' }>).c;
        expect(p.find((n) => n.t === 'code')).toEqual({ t: 'code', s: 'a*b*' });
        expect(p.some((n) => n.t === 'strong' && text(n.c) === 'b')).toBe(true);
        expect(p.some((n) => n.t === 'em' && text(n.c) === 'i')).toBe(true);
        expect(p.some((n) => n.t === 'del' && text(n.c) === 's')).toBe(true);
        const links = p.filter((n): n is Extract<Inline, { t: 'link' }> => n.t === 'link').map((n) => n.url);
        expect(links).toEqual(['https://x', 'https://y', 'https://z.example/p']);
    });

    it('MD-P7 raw HTML stays text: there is no HTML node', () => {
        const src = '<img src=x onerror=alert(1)><script>x</script>';
        const b = parseMarkdown(src);
        expect(b).toHaveLength(1);
        expect(b[0].t).toBe('para');
        expect(text((b[0] as Extract<Block, { t: 'para' }>).c)).toBe(src);
        expect(JSON.stringify(b)).not.toMatch(/"t":"(?:html|raw)"/);
    });

    it('MD-P8 an image is kept as alt + url', () => {
        const p = (parseMarkdown('![logo](https://x/a.png)')[0] as Extract<Block, { t: 'para' }>).c;
        expect(p).toEqual([{ t: 'image', alt: 'logo', url: 'https://x/a.png' }]);
    });

    it('MD-P9 limits: at most MAX_BLOCKS blocks, nesting capped, fast', () => {
        const many = Array.from({ length: 6000 }, (_, i) => `# h${i}`).join('\n');
        const t0 = Date.now();
        const b = parseMarkdown(many);
        expect(b.length).toBeLessThanOrEqual(MAX_BLOCKS + 1);
        expect(b[b.length - 1].t).toBe('text');
        const deep = parseMarkdown(`${'>'.repeat(20)} deep`);
        let depth = 0;
        let cur: Block | undefined = deep[0];
        while (cur && cur.t === 'quote') { depth++; cur = cur.blocks[0]; }
        expect(depth).toBeLessThanOrEqual(MAX_DEPTH);
        expect(cur?.t).toBe('text');
        const stars = parseMarkdown('*a '.repeat(20000));
        expect(stars).toHaveLength(1);
        expect(Date.now() - t0).toBeLessThan(2000);
    });
});

describe('codeBlockText', () => {
    it('MD-P10 the n-th code block in document order, nested ones included', () => {
        const src = '```\nfirst\n```\n- item\n\n  ```js\nsecond\n  ```\n> ```\n> third\n> ```';
        expect(codeBlockText(src, 0)).toBe('first');
        expect(codeBlockText(src, 1)).toBe('second');
        expect(codeBlockText(src, 2)).toBe('third');
        expect(codeBlockText(src, 7)).toBeUndefined();
    });
});

describe('pageTurns', () => {
    it('PG-1 120 small turns page as 50 / 50 / 20', () => {
        const turns = Array.from({ length: 120 }, (_, i) => ({ text: `t${i}` }));
        const a = pageTurns(turns, 0);
        const b = pageTurns(turns, 50);
        const c = pageTurns(turns, 100);
        expect([a.turns.length, b.turns.length, c.turns.length]).toEqual([50, 50, 20]);
        expect([a.more, b.more, c.more]).toEqual([true, true, false]);
        expect(c.turns[0].text).toBe('t100');
    });

    it('PG-2 the character cap: 300 KB turns travel one per page; a 600 KB turn alone', () => {
        const big = 'x'.repeat(300 * 1024);
        const turns = [{ text: big }, { text: big }, { text: 'y'.repeat(600 * 1024) }, { text: 'z' }];
        expect(pageTurns(turns, 0).turns).toHaveLength(1);
        const third = pageTurns(turns, 2);
        expect(third.turns).toHaveLength(1);
        expect(third.turns[0].text.length).toBeGreaterThan(PAGE_CHARS);
        expect(third.more).toBe(true);
        expect(pageTurns(turns, 3)).toMatchObject({ from: 3, more: false });
    });
});
