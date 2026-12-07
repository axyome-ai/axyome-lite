/**
 * One progress bar for the whole page (PB-1): determinate when the total is known, otherwise a moving
 * stripe (static under prefers-reduced-motion, in chats.css). The words come from progressText, shared with the
 * status bar and the command line.
 */
import { progressPercent, progressText, type ProgressState } from '../render/progress-text';
import { el } from './md-dom';

export interface ProgressOptions {
    /** A thin bar with no label (above figures that are already shown). */
    slim?: boolean;
    /** Fixed words instead of progressText (for steps with no count, e.g. "Opening a 142 MB chat…"). */
    label?: string;
}

/** A new bar; `state` undefined → indeterminate. */
export function renderProgress(doc: Document, state?: ProgressState, opts: ProgressOptions = {}): HTMLElement {
    const box = el(doc, 'div', `lite-progress${opts.slim ? ' slim' : ''}`);
    const bar = el(doc, 'div', 'bar');
    bar.setAttribute('role', 'progressbar');
    bar.appendChild(el(doc, 'div', 'fill'));
    box.appendChild(bar);
    if (!opts.slim) { box.appendChild(el(doc, 'p', 'label')); }
    updateProgress(box, state, opts.label);
    return box;
}

/** Updates a bar made by renderProgress in place. */
export function updateProgress(box: HTMLElement, state?: ProgressState, label?: string): void {
    const bar = box.querySelector('.bar') as HTMLElement;
    const fill = box.querySelector('.fill') as HTMLElement;
    const text = box.querySelector('.label');
    const determinate = !!state && state.total > 0;
    box.classList.toggle('indeterminate', !determinate);
    if (determinate) {
        const pct = progressPercent(state);
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');
        bar.setAttribute('aria-valuenow', String(pct));
        fill.style.width = `${pct}%`;
    } else {
        bar.removeAttribute('aria-valuemin');
        bar.removeAttribute('aria-valuemax');
        bar.removeAttribute('aria-valuenow');
        fill.style.width = '';
    }
    const words = label ?? (state ? progressText(state) : 'Working…');
    bar.setAttribute('aria-label', words || 'Done');
    if (text) { text.textContent = words; }
}
