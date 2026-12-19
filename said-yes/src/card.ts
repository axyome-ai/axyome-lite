/**
 * What the person sees: the text in the terminal, and the picture (1200×630 SVG and a page with "Save PNG").
 * All three are built from `Count`, which holds numbers and dates only, so no chat text can reach them.
 */
import { pngScript, WRAPPED_HTML_CSP } from '../../src/render/wrapped-html';
import { CARD_HEIGHT, CARD_WIDTH, escapeXml, groupDigits, MONTHS } from '../../src/render/wrapped-svg';
import type { Count } from './count';

const FONT = "'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif";
const times = (n: number): string => `${groupDigits(n)} ${n === 1 ? 'time' : 'times'}`;
const longDate = (iso: string): string => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

export function cardText(c: Count): string {
    if (c.replies === 0) { return `No replies typed in Claude Code in the last ${c.days} days.\n`; }
    if (c.goAheads === 0) {
        return `0 so far: none of the ${groupDigits(c.replies)} ${c.replies === 1 ? 'reply' : 'replies'} you typed in the last ${c.days} days only said go ahead.\nThe rule knows English only for now.\n`;
    }
    return [
        `You said "yes" to your AI at least ${times(c.goAheads)} in ${c.days} days.`,
        `That is ${groupDigits(c.goAheads)} of the ${groupDigits(c.replies)} ${c.replies === 1 ? 'reply' : 'replies'} you typed.${c.bestDay ? ` Best day: ${longDate(c.bestDay.date)}, ${times(c.bestDay.count)}.` : ''}`,
        '',
        'Counted: replies that only say go ahead, such as "go", "yes, do it" or "push it".',
        'English only, Claude Code only. It misses some, and can get a few wrong.',
        'Nothing left this computer.',
        '',
        'You said yes. To what? Axyome XM keeps the record: https://axyome.ai',
        '',
    ].join('\n');
}

const text = (x: number, y: number, size: number, weight: number, fill: string, body: string, anchor = 'start'): string =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escapeXml(body)}</text>`;

export function renderCardSvg(c: Count): string {
    const white = '#ffffff';
    const muted = '#cbd5e1';
    const accent = '#a5b4fc';
    const facts = [`${longDate(c.from)} to ${longDate(c.to)}`];
    if (c.bestDay) { facts.push(`best day: ${longDate(c.bestDay.date)}, ${times(c.bestDay.count)}`); }
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}" font-family="${escapeXml(FONT)}">`,
        `<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#0f172a"/>`,
        `<rect width="${CARD_WIDTH}" height="14" fill="#6366f1"/>`,
        text(72, 122, 46, 600, white, 'I said "yes" to my AI'),
        text(72, 178, 34, 500, muted, 'at least'),
        text(64, 350, 190, 800, white, groupDigits(c.goAheads)),
        text(72, 418, 46, 600, white, `${c.goAheads === 1 ? 'time' : 'times'} in ${c.days} days.`),
        text(72, 482, 34, 600, accent, 'Ask me what I approved.'),
        text(72, 528, 24, 500, muted, facts.join(' · ')),
        `<rect y="556" width="${CARD_WIDTH}" height="74" fill="#1e293b"/>`,
        text(72, 602, 26, 600, white, 'What is yours?  npx said-yes'),
        text(1128, 602, 26, 600, accent, 'axyome.ai', 'end'),
        '</svg>',
    ].join('\n');
}

export function renderCardHtml(svg: string, pngName: string): string {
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
        '<title>I said yes to my AI</title>',
        '<style>body{margin:0;padding:24px;background:#f3f4f6;font-family:system-ui,sans-serif;color:#111827}'
            + '#card svg{max-width:100%;height:auto;box-shadow:0 2px 12px rgba(0,0,0,.12);border-radius:12px}'
            + 'button{font:inherit;font-weight:600;margin-top:16px;padding:10px 18px;border:0;border-radius:8px;background:#6366f1;color:#fff;cursor:pointer}'
            + 'p{color:#4b5563}</style>',
        '</head>', '<body>', `<div id="card">${svg}</div>`, '<button id="save" type="button">Save PNG</button>',
        '<p>Made on your computer. Nothing was sent anywhere; share the picture only if you want to.</p>',
        `<script>${script}</script>`, '</body>', '</html>', '',
    ].join('\n');
}
