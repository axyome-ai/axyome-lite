/**
 * The Limits tab: Copilot credits per day this month (as recorded in the chat files), the Codex limit windows (U-8)
 * and Claude Code's retention (U-9). DOM only, hand-made SVG with a table twin.
 */
import type { UsageView, WebviewMessage } from '../vscode/chats-protocol';
import { renderBars } from './charts';
import { el } from './md-dom';
import { XM_LINES, xmLine } from './xm';
import { credits, renderCodexLimits, renderRetention } from './usage';

/** DW-7: one bar per day of this month with credits. */
export function renderCreditsMonth(doc: Document, days: UsageView['creditsMonth']): HTMLElement {
    if (!days.length) {
        const c = el(doc, 'section', 'card');
        c.appendChild(el(doc, 'h3', undefined, 'Copilot credits this month'));
        c.appendChild(el(doc, 'p', 'note', 'No Copilot credits recorded this month.'));
        return c;
    }
    const total = days.reduce((s, d) => s + d.credits, 0);
    const f = renderBars(doc, `Copilot credits this month: ${credits(total)}`, days.map((d) => ({ label: d.date, value: d.credits, display: credits(d.credits), cls: 's-copilot' })), undefined, 'As recorded in your chat files. Older Copilot chats did not record credits.', true);
    return f;
}

export function renderLimits(doc: Document, v: UsageView, post: (m: WebviewMessage) => void, now: number, xmInstalled = false): HTMLElement {
    const root = el(doc, 'div', 'limits');
    root.appendChild(renderCreditsMonth(doc, v.creditsMonth));
    if (v.codexLimits) { root.appendChild(renderCodexLimits(doc, v.codexLimits, now)); } else {
        const c = el(doc, 'section', 'card');
        c.appendChild(el(doc, 'h3', undefined, 'Codex limits'));
        c.appendChild(el(doc, 'p', 'note', v.assistants.includes('codex') ? 'No Codex limit recorded in your Codex chats.' : 'Codex is not selected.'));
        root.appendChild(c);
    }
    if (v.retention) {
        const r = renderRetention(doc, v.retention, post);
        if (r) { root.appendChild(r); } else { root.appendChild(el(doc, 'p', 'note', `Claude Code keeps chats for ${v.retention.days} days; none is due in the next 7 days.`)); }
        // F-1: where Claude Code's retention shows, the one way to keep a record of every session.
        root.appendChild(xmLine(doc, XM_LINES.retention, xmInstalled, post));
    }
    return root;
}
