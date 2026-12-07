/**
 * "Share my month / week" (LD-8): a 1200×630 SVG card and three lines of text for one period.
 *
 * Privacy (P-4, as the year card): the card is built from `CardFigures`, which holds numbers, the period and dates
 * only. It never contains a file path, a chat title, a project or folder name, a user name or a model name.
 * Every number is formatted here, so the same figures always give the same bytes.
 */
import { ASSISTANT_LABEL, ASSISTANTS, type Assistant } from '../model';
import type { Period, UsageData } from '../usage/aggregate';
import { pngScript, WRAPPED_HTML_CSP } from './wrapped-html';
import { CARD_HEIGHT, CARD_WIDTH, escapeXml, groupDigits, MONTHS, shortCount } from './wrapped-svg';

export interface CardFigures {
    period: Period;
    /** Local dates YYYY-MM-DD; `from` null for all time. */
    from: string | null;
    to: string;
    prompts: number;
    activeDays: number;
    streak: number;
    longest: number;
    tokens: Record<Assistant, number>;
    credits: number | null;
}

/** The only path from the dashboard's data to the card: numbers and dates. */
export function cardFigures(d: Pick<UsageData, 'byAssistant' | 'period' | 'from' | 'to' | 'perDay' | 'tiles' | 'streak'>): CardFigures {
    const tokens = Object.fromEntries(ASSISTANTS.map((a) => [a, d.byAssistant[a]?.total ?? 0])) as Record<Assistant, number>;
    return {
        period: d.period,
        from: d.from ? d.perDay[0]?.date ?? d.from.slice(0, 10) : null,
        to: d.perDay[d.perDay.length - 1]?.date ?? d.to.slice(0, 10),
        prompts: d.tiles.prompts,
        activeDays: d.tiles.activeDays,
        streak: d.streak.current,
        longest: d.streak.longest,
        tokens,
        credits: d.tiles.credits,
    };
}

const FONT = "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif";
const shortDate = (iso: string): string => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${iso.slice(0, 4)}`;

/** "My AI coding month", "… week", … */
export function cardTitle(f: CardFigures): string {
    switch (f.period) {
        case 'today': return 'My AI coding day';
        case 7: return 'My AI coding week';
        case 30: return 'My AI coding month';
        case 90: return 'My AI coding quarter';
        default: return 'My AI coding so far';
    }
}

export function cardRange(f: CardFigures): string {
    if (f.from === null) { return `until ${shortDate(f.to)}`; }
    return f.from === f.to ? shortDate(f.to) : `${shortDate(f.from)} to ${shortDate(f.to)}`;
}

const plural = (n: number, one: string, many: string): string => `${groupDigits(n)} ${n === 1 ? one : many}`;
const text = (x: number, y: number, size: number, weight: number, fill: string, body: string, anchor = 'start'): string =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(body)}</text>`;
/** The dashboard's assistant colours (blue, purple, orange), darkened for a white card. */
const COLOR: Record<Assistant, string> = { copilot: '#2563eb', claude: '#8b5cf6', codex: '#d97706' };

export function renderPeriodCardSvg(f: CardFigures): string {
    const ink = '#111827';
    const muted = '#4b5563';
    const accent = '#6366f1';
    const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" font-family="${escapeXml(FONT)}">`,
        `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#ffffff"/>`,
        `<rect width="${CARD_WIDTH}" height="14" fill="${accent}"/>`,
        text(72, 92, 34, 700, ink, cardTitle(f)),
        text(72, 132, 24, 500, muted, cardRange(f)),
        text(1128, 92, 26, 600, accent, 'Axyome Lite', 'end'),
    ];
    const facts: [string, string][] = [
        ['Prompts', groupDigits(f.prompts)],
        ['Active days', groupDigits(f.activeDays)],
        ['Streak', plural(f.streak, 'day', 'days')],
    ];
    facts.forEach(([label, value], i) => {
        const x = 72 + i * 360;
        parts.push(`<rect x="${x}" y="164" width="336" height="118" rx="14" fill="#f3f4f6"/>`);
        parts.push(text(x + 22, 202, 22, 500, muted, label));
        parts.push(text(x + 22, 256, 44, 800, ink, value));
    });
    const rows = ASSISTANTS.filter((a) => f.tokens[a] > 0 || (a === 'copilot' && (f.credits ?? 0) > 0));
    const max = Math.max(1, ...rows.map((a) => f.tokens[a]));
    rows.forEach((a, i) => {
        const y = 330 + i * 58;
        const w = Math.max(6, Math.round((f.tokens[a] / max) * 520));
        parts.push(text(72, y + 26, 26, 600, ink, ASSISTANT_LABEL[a]));
        parts.push(`<rect x="290" y="${y + 4}" width="${w}" height="30" rx="6" fill="${COLOR[a]}"/>`);
        let label = `${shortCount(f.tokens[a])} tokens`;
        if (a === 'copilot' && f.credits !== null && f.credits > 0) { label += `, ${shortCount(Math.round(f.credits * 100) / 100)} credits`; }
        parts.push(text(290 + w + 16, y + 28, 24, 500, muted, label));
    });
    if (!rows.length) { parts.push(text(72, 360, 26, 500, muted, 'No tokens recorded in this period.')); }
    parts.push(`<rect y="546" width="${CARD_WIDTH}" height="84" fill="#f9fafb"/>`);
    // Short enough not to reach "axyome.ai" in a wide font (DejaVu Sans on Linux): the name is already at the top.
    parts.push(text(72, 598, 24, 600, ink, 'Made on my computer, free and open source'));
    parts.push(text(1128, 598, 26, 600, accent, 'axyome.ai', 'end'));
    parts.push('</svg>');
    return parts.join('\n');
}

/** The page `axyome-lite card` writes beside the SVG: the card and a "Save PNG" button (as the year card's page). */
export function renderPeriodCardHtml(svg: string, title: string, pngName: string): string {
    const script = pngScript(`
document.getElementById('save').addEventListener('click', function () {
  var svgText = new XMLSerializer().serializeToString(document.querySelector('#card svg'));
  axyomeCardPng(svgText, function (canvas) {
    canvas.toBlob(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ${JSON.stringify(pngName)};
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, 'image/png');
  });
});`);
    return [
        '<!DOCTYPE html>', '<html lang="en">', '<head>', '<meta charset="utf-8">',
        `<meta http-equiv="Content-Security-Policy" content="${WRAPPED_HTML_CSP}">`,
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>${escapeXml(title)}</title>`,
        '<style>body{margin:0;padding:24px;background:#f3f4f6;font-family:system-ui,sans-serif;color:#111827}'
            + '#card svg{max-width:100%;height:auto;box-shadow:0 2px 12px rgba(0,0,0,.12);border-radius:12px}'
            + 'button{font:inherit;font-weight:600;margin-top:16px;padding:10px 18px;border:0;border-radius:8px;background:#6366f1;color:#fff;cursor:pointer}'
            + 'p{color:#4b5563}</style>',
        '</head>', '<body>', `<div id="card">${svg}</div>`, '<button id="save" type="button">Save PNG</button>',
        '<p>Made on your computer by Axyome Lite. Nothing was sent anywhere; share the picture only if you want to.</p>',
        `<script>${script}</script>`, '</body>', '</html>', '',
    ].join('\n');
}

/** Three lines to copy, with the card's figures. */
export function periodCardText(f: CardFigures): string {
    const tok = ASSISTANTS.filter((a) => f.tokens[a] > 0).map((a) => `${ASSISTANT_LABEL[a]} ${shortCount(f.tokens[a])}`).join(' · ');
    const lines = [
        `${cardTitle(f)} (${cardRange(f)}): ${plural(f.prompts, 'prompt', 'prompts')}, ${plural(f.activeDays, 'active day', 'active days')}, streak ${plural(f.streak, 'day', 'days')}.`,
        `Tokens: ${tok || 'none recorded'}${f.credits !== null && f.credits > 0 ? `; Copilot credits ${Math.round(f.credits * 100) / 100}` : ''}.`,
        'Made with Axyome Lite · https://axyome.ai/?ref=card',
    ];
    return lines.join('\n');
}

/** The card's own words: a forbidden string found only inside these is not a leak (a project named "Code"). */
const CARD_WORDS = [
    FONT, 'Made on my computer, free and open source', 'No tokens recorded in this period.',
    'My AI coding day', 'My AI coding week', 'My AI coding month', 'My AI coding quarter', 'My AI coding so far',
    'Axyome Lite', 'axyome.ai', 'Prompts', 'Active days', 'Streak', 'tokens', 'credits', 'until', ' to ',
    ...Object.values(ASSISTANT_LABEL), ...MONTHS.map((m) => m.slice(0, 3)),
];

/**
 * The LD-8 check before writing a card: which of `forbidden` (home path, user name, projects, titles, models) appear
 * in the SVG. The card's fixed words are removed first; strings shorter than 3 characters or made of digits and
 * punctuation only (they would match a figure) are not checked.
 */
export function cardLeaks(svg: string, forbidden: readonly string[]): string[] {
    // Text nodes and the values of attributes the renderer does not use for layout: the markup's own names (rect,
    // fill, …) and layout values (end, #ffffff, the SVG namespace) are not content.
    const SAFE = new Set(['xmlns', 'width', 'height', 'viewBox', 'font-family', 'x', 'y', 'rx', 'fill', 'font-size', 'font-weight', 'text-anchor']);
    const content = [
        ...[...svg.matchAll(/>([^<]+)</g)].map((m) => m[1]),
        ...[...svg.matchAll(/\s([\w:-]+)="([^"]*)"/g)].filter((m) => !SAFE.has(m[1])).map((m) => m[2]),
    ].join('\n');
    let hay = content.toLowerCase();
    for (const w of [...CARD_WORDS].sort((a, b) => b.length - a.length)) { hay = hay.split(escapeXml(w).toLowerCase()).join(' '); }
    return forbidden.filter((s) => {
        const t = s.trim();
        if (t.length < 3 || !/[A-Za-zÀ-￿]/.test(t)) { return false; }
        return hay.includes(t.toLowerCase()) || hay.includes(escapeXml(t).toLowerCase());
    });
}
