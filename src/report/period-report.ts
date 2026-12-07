/**
 * "Export report" (LD-9): the dashboard's tables for one period as Markdown. Counts only: no chat text, no chat title,
 * no file path. Project names only when the user ticks "Include project names".
 */
import { ASSISTANT_LABEL, ASSISTANTS } from '../model';
import type { Delta, UsageData } from '../usage/aggregate';
import { windowLabel } from '../usage/codex-limits';
import { groupDigits } from '../render/wrapped-svg';

export interface ReportOptions {
    includeProjects?: boolean;
    /** When the report was made (ISO); shown in the header. */
    generatedAt: string;
}

/** A table cell: `|` and line breaks would break the table. */
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
const n = (v: number): string => groupDigits(v);
const credits = (v: number | null): string => (v === null ? '-' : String(Math.round(v * 100) / 100));
const pct = (v: number | null): string => (v === null ? '-' : `${Math.round(v * 1000) / 10} %`);
const delta = (d: Delta): string => (d === null ? '' : d === 'new' ? 'new' : `${d > 0 ? '+' : ''}${d} %`);

function table(head: string[], rows: string[][]): string[] {
    return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`), ''];
}

export function renderPeriodReport(d: UsageData, opts: ReportOptions): string {
    const out: string[] = [];
    out.push(`# AI coding usage: ${d.label}`, '');
    const range = d.from ? `${d.from.slice(0, 10)} to ${d.to.slice(0, 10)}` : `until ${d.to.slice(0, 10)}`;
    out.push(`${range} · assistants: ${d.assistants.map((a) => ASSISTANT_LABEL[a]).join(', ')} · made ${opts.generatedAt.slice(0, 16).replace('T', ' ')} UTC by Axyome Lite, on this computer.`, '');
    out.push('Counts read from the chat files on this computer. No chat text, chat title or file path is included.', '');

    out.push('## Summary', '');
    const t = d.tiles;
    out.push(...table(['Figure', 'Value', 'Change'], [
        ['Prompts', n(t.prompts), delta(d.deltas.prompts)],
        ['Model requests', n(t.requests), delta(d.deltas.requests)],
        ['Tool calls', n(t.toolCalls), delta(d.deltas.toolCalls)],
        ['Active days', n(t.activeDays), delta(d.deltas.activeDays)],
        ['Tokens', n(t.tokens), delta(d.deltas.tokens)],
        ['Copilot credits', credits(t.credits), delta(d.deltas.credits)],
    ]));
    out.push(`Streak: ${n(d.streak.current)} days in a row now, longest ${n(d.streak.longest)}.`, '');

    out.push('## Tokens by assistant', '');
    out.push(...table(['Assistant', 'Requests', 'Input', 'Output', 'Cache read', 'Cache write', 'Total'],
        ASSISTANTS.filter((a) => d.byAssistant[a]).map((a) => {
            const s = d.byAssistant[a] as NonNullable<UsageData['byAssistant'][typeof a]>;
            return [ASSISTANT_LABEL[a], n(s.requests), n(s.input), n(s.output), n(s.cacheRead), n(s.cacheWrite), n(s.total)];
        })));

    if (d.models.length) {
        out.push('## Models', '');
        out.push(...table(['Assistant', 'Model', 'Requests', 'Tokens', 'Cache hit', 'Credits'],
            d.models.map((m) => [ASSISTANT_LABEL[m.assistant], m.model, n(m.requests), n(m.total), pct(m.cacheHit), credits(m.credits)])));
    }

    if (d.tools.length) {
        out.push('## Tools', '');
        out.push(...table(['Assistant', 'Tool', 'Calls', 'Failures'],
            d.tools.map((x) => [ASSISTANT_LABEL[x.assistant], x.name, n(x.calls), x.failurePct === null ? 'not recorded' : `${x.failurePct} %`])));
    }

    if (opts.includeProjects && d.projects.length) {
        out.push('## Projects', '');
        out.push(...table(['Project', 'Chats', 'Prompts', 'Tokens', 'Credits'],
            d.projects.map((p) => [p.project, n(p.chats), n(p.prompts), n(p.tokens), credits(p.credits)])));
    }

    if (d.codexLimits) {
        out.push('## Codex limits', '');
        out.push(...table(['Window', 'Used', 'Resets'], d.codexLimits.windows.map((w) => [windowLabel(w.minutes), `${Math.round(w.usedPercent)} %`, w.resetsAt.slice(0, 16).replace('T', ' ') + ' UTC'])));
        out.push(`As last recorded in a Codex chat, ${d.codexLimits.at.slice(0, 16).replace('T', ' ')} UTC.`, '');
    }

    if (d.coverage.length) {
        out.push('## Coverage', '');
        for (const c of d.coverage) { out.push(`- ${c}`); }
        out.push('');
    }
    out.push('Made with Axyome Lite, free and open source: https://axyome.ai', '');
    return out.join('\n');
}
