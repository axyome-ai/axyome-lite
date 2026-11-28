/**
 * The page `axyome-lite wrapped` writes beside the SVG: the card, and a "Save PNG" button that draws the card on a
 * canvas and downloads the PNG. Self-contained: no remote file, no request; the CSP allows only inline style and
 * script and data:/blob: images.
 */
import { CARD_HEIGHT, CARD_WIDTH, escapeXml } from './wrapped-svg';

export const WRAPPED_HTML_CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";

/** Browser script: SVG → blob image → 2x canvas → PNG download. Shared with the VS Code panel. */
export function pngScript(onPng: string): string {
    return `
function axyomeCardPng(svgText, done) {
  var img = new Image();
  var url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  img.onload = function () {
    var c = document.createElement('canvas');
    c.width = ${CARD_WIDTH * 2}; c.height = ${CARD_HEIGHT * 2};
    var g = c.getContext('2d');
    g.scale(2, 2);
    g.drawImage(img, 0, 0, ${CARD_WIDTH}, ${CARD_HEIGHT});
    URL.revokeObjectURL(url);
    done(c);
  };
  img.src = url;
}
${onPng}`;
}

export function renderWrappedHtml(svg: string, year: number): string {
    const name = `axyome-wrapped-${year}.png`;
    const script = pngScript(`
document.getElementById('save').addEventListener('click', function () {
  var svgText = new XMLSerializer().serializeToString(document.querySelector('#card svg'));
  axyomeCardPng(svgText, function (canvas) {
    canvas.toBlob(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = ${JSON.stringify(name)};
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, 'image/png');
  });
});`);
    return [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        `<meta http-equiv="Content-Security-Policy" content="${WRAPPED_HTML_CSP}">`,
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>My AI coding year ${escapeXml(String(year))}</title>`,
        '<style>body{margin:0;padding:24px;background:#f3f4f6;font-family:system-ui,sans-serif;color:#111827}'
            + '#card svg{max-width:100%;height:auto;box-shadow:0 2px 12px rgba(0,0,0,.12);border-radius:12px}'
            + 'button{font:inherit;font-weight:600;margin-top:16px;padding:10px 18px;border:0;border-radius:8px;background:#6366f1;color:#fff;cursor:pointer}'
            + 'p{color:#4b5563}</style>',
        '</head>',
        '<body>',
        `<div id="card">${svg}</div>`,
        '<button id="save" type="button">Save PNG</button>',
        '<p>Made on your computer by Axyome Lite. Nothing was sent anywhere; share the picture only if you want to.</p>',
        `<script>${script}</script>`,
        '</body>',
        '</html>',
        '',
    ].join('\n');
}
