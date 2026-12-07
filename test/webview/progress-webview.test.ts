// @vitest-environment jsdom
/** PB-T3, PB-T4, PB-T13, PB-T14: the page's progress bar, the reader's bar for a large chat, the list's titles bar. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionRow } from '../../src/vscode/chats-protocol';
import { createList, NO_FILTER } from '../../src/webview/list';
import { renderProgress, updateProgress } from '../../src/webview/progress';
import { createReader, OPEN_BAR_BYTES, OPEN_BAR_DELAY_MS } from '../../src/webview/reader';

const bar = (box: HTMLElement): HTMLElement => box.querySelector('[role="progressbar"]') as HTMLElement;

describe('renderProgress', () => {
    it('PB-T3 determinate: role, ARIA values, fill width and words', () => {
        const box = renderProgress(document, { done: 25, total: 100 });
        expect(bar(box).getAttribute('aria-valuenow')).toBe('25');
        expect(bar(box).getAttribute('aria-valuemin')).toBe('0');
        expect(bar(box).getAttribute('aria-valuemax')).toBe('100');
        expect((box.querySelector('.fill') as HTMLElement).style.width).toBe('25%');
        expect(box.classList.contains('indeterminate')).toBe(false);
        expect(box.querySelector('.label')?.textContent).toBe('Reading 25 of 100 chats · 25 %');
        expect(bar(box).getAttribute('aria-label')).toBe('Reading 25 of 100 chats · 25 %');
    });

    it('PB-T4 indeterminate, then updated in place, and clamped at 100 %', () => {
        const box = renderProgress(document, undefined, { label: 'Opening…' });
        expect(box.classList.contains('indeterminate')).toBe(true);
        expect(bar(box).hasAttribute('aria-valuenow')).toBe(false);
        expect(box.querySelector('.label')?.textContent).toBe('Opening…');
        const fill = box.querySelector('.fill');
        updateProgress(box, { done: 50, total: 100 });
        expect(box.querySelector('.fill')).toBe(fill);
        expect(box.classList.contains('indeterminate')).toBe(false);
        expect(bar(box).getAttribute('aria-valuenow')).toBe('50');
        updateProgress(box, { done: 120, total: 100 });
        expect(bar(box).getAttribute('aria-valuenow')).toBe('100');
        expect((fill as HTMLElement).style.width).toBe('100%');
        // slim: no label
        expect(renderProgress(document, { done: 1, total: 2 }, { slim: true }).querySelector('.label')).toBeNull();
    });
});

describe('createReader().loading', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('PB-T13 a large chat shows a bar only if it takes longer than the delay', () => {
        vi.useFakeTimers();
        const r = createReader(document, () => undefined, () => undefined);
        const size = OPEN_BAR_BYTES * 6; // 150 MB with the 25 MB threshold
        const page = { type: 'chat' as const, id: 'claude:a', title: 'A', assistant: 'claude' as const, size, turns: [], from: 0, more: false, total: 0 };
        // arrives at 200 ms: never a bar
        r.loading('claude:a', size);
        vi.advanceTimersByTime(200);
        r.render(page);
        vi.advanceTimersByTime(1000);
        expect(r.el.querySelector('.lite-progress')).toBeNull();
        // arrives at 600 ms: a bar from 300 ms until then
        r.loading('claude:a', size);
        vi.advanceTimersByTime(OPEN_BAR_DELAY_MS - 1);
        expect(r.el.querySelector('.lite-progress')).toBeNull();
        vi.advanceTimersByTime(1);
        expect(r.el.querySelector('.lite-progress .label')?.textContent).toBe('Opening a 150.0 MB chat…');
        vi.advanceTimersByTime(300);
        r.render(page);
        expect(r.el.querySelector('.lite-progress')).toBeNull();
        // a small chat: never a bar
        r.loading('claude:b', OPEN_BAR_BYTES - 1);
        vi.advanceTimersByTime(5000);
        expect(r.el.querySelector('.lite-progress')).toBeNull();
        expect(r.el.textContent).toContain('Opening…');
    });
});

describe('createList().onTitles', () => {
    it('PB-T14 the titles bar shows while titles are read, then hides', () => {
        const rows: SessionRow[] = [{ id: 'claude:a', assistant: 'claude', mtimeMs: 1, size: 10 }];
        const list = createList(document, rows, NO_FILTER, { now: () => 2, onOpen: () => undefined, onFilter: () => undefined });
        const box = list.el.querySelector('.list-progress') as HTMLElement;
        expect(box.hidden).toBe(true);
        list.onTitles({ 'claude:a': 'First' }, {}, 400, 1231);
        expect(box.hidden).toBe(false);
        expect(box.querySelector('.label')?.textContent).toBe('Reading 400 of 1,231 titles · 32 %');
        list.onTitles({}, {}, 1231, 1231);
        expect(box.hidden).toBe(true);
        // a message without counts (an older host) leaves it as it is
        list.onTitles({}, {});
        expect(box.hidden).toBe(true);
    });
});
