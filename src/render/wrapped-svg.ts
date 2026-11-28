/**
 * The "My AI coding year" card: one 1200x630 SVG string, and a short plain-text summary.
 *
 * The card shows counts only. It never contains a file path, a chat title, a project or folder name, a user name or
 * a model name: its inputs are WrappedStats and token totals, which hold none of these.
 * Every number is formatted here (not with the system locale), so the same figures always give the same bytes.
 */
import { ASSISTANT_LABEL, ASSISTANTS } from '../model';
import type { WrappedStats } from '../stats/wrapped';
import type { RecentTokens, TokenTotals } from '../stats/tokens';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
const FONT = "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif";

export function escapeXml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** 1234567 → "1,234,567". */
export function groupDigits(n: number): string {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 12345678 → "12.3 M" (K, M, B). */
export function shortCount(n: number): string {
    if (n >= 1e9) { return `${(n / 1e9).toFixed(1)} B`; }
    if (n >= 1e6) { return `${(n / 1e6).toFixed(1)} M`; }
    if (n >= 1e3) { return `${(n / 1e3).toFixed(1)} K`; }
    return String(n);
}

const plural = (n: number, one: string, many: string): string => `${groupDigits(n)} ${n === 1 ? one : many}`;

/** "Claude Code 12.3 M · Codex 1.1 M" for the assistants with chats in the year and a token figure; '' when none. */
function tokenText(s: WrappedStats, t: RecentTokens): string {
    const parts: string[] = [];
    const add = (label: string, count: number, totals: TokenTotals | null): void => {
        if (count > 0 && totals && totals.total > 0) { parts.push(`${label} ${shortCount(totals.total)}`); }
    };
    add(ASSISTANT_LABEL.claude, s.perAssistant.claude, t.claude);
    add(ASSISTANT_LABEL.codex, s.perAssistant.codex, t.codex);
    return parts.join(' · ');
}

const text = (x: number, y: number, size: number, weight: number, fill: string, body: string, anchor = 'start'): string =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(body)}</text>`;

export function renderWrappedSvg(s: WrappedStats, t: RecentTokens): string {
    const ink = '#111827';
    const muted = '#4b5563';
    const accent = '#6366f1';
    const counts = ASSISTANTS.filter((a) => s.perAssistant[a] > 0).map((a) => `${ASSISTANT_LABEL[a]} ${groupDigits(s.perAssistant[a])}`).join('  ·  ');
    const facts: [string, string][] = [
        ['Active days', groupDigits(s.activeDays)],
        ['Longest streak', plural(s.longestStreak, 'day', 'days')],
        ['Busiest month', s.busiestMonth === null ? '-' : MONTHS[s.busiestMonth - 1]],
        ['Busiest day', s.busiestWeekday === null ? '-' : WEEKDAYS[s.busiestWeekday]],
    ];
    const tokens = tokenText(s, t);
    const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" font-family="${escapeXml(FONT)}">`,
        `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#ffffff"/>`,
        `<rect width="${CARD_WIDTH}" height="14" fill="${accent}"/>`,
        text(72, 96, 30, 600, accent, 'My AI coding year'),
        text(72, 200, 112, 800, ink, String(s.year)),
        text(1128, 200, 64, 700, ink, plural(s.total, 'chat', 'chats'), 'end'),
        text(72, 262, 30, 500, muted, counts),
    ];
    facts.forEach(([label, value], i) => {
        const x = 72 + i * 270;
        parts.push(`<rect x="${x}" y="300" width="246" height="128" rx="14" fill="#f3f4f6"/>`);
        parts.push(text(x + 20, 342, 22, 500, muted, label));
        parts.push(text(x + 20, 396, 36, 700, ink, value));
    });
    if (tokens) { parts.push(text(72, 486, 28, 500, muted, `Tokens: ${tokens}`)); }
    parts.push(`<rect y="546" width="${CARD_WIDTH}" height="84" fill="#f9fafb"/>`);
    parts.push(text(72, 598, 28, 600, ink, 'Made with Axyome Lite'));
    parts.push(text(1128, 598, 28, 600, accent, 'axyome.ai', 'end'));
    parts.push('</svg>');
    return parts.join('\n');
}

/** About three lines for "Copy summary text": the same figures as the card, no paths, titles or names. */
export function wrappedSummaryText(s: WrappedStats, t: RecentTokens): string {
    const counts = ASSISTANTS.filter((a) => s.perAssistant[a] > 0).map((a) => `${ASSISTANT_LABEL[a]} ${groupDigits(s.perAssistant[a])}`).join(', ');
    const lines = [
        `My AI coding year ${s.year}: ${plural(s.total, 'chat', 'chats')} (${counts}).`,
        `${plural(s.activeDays, 'active day', 'active days')}, longest streak ${plural(s.longestStreak, 'day', 'days')}`
            + `${s.busiestMonth === null ? '' : `, busiest month ${MONTHS[s.busiestMonth - 1]}`}.`,
    ];
    const tokens = tokenText(s, t);
    if (tokens) { lines.push(`Tokens: ${tokens}.`); }
    lines.push('Made with Axyome Lite · https://axyome.ai/?ref=wrapped');
    return lines.join('\n');
}
